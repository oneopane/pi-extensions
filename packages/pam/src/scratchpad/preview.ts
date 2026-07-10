import ts from "typescript";
import { listAgentsService, listTypedRegistryAgentsService, type ServiceContext } from "../services";
import { resolveScratchpadPolicy, policyForScratchpadMode } from "./policy";
import { validatePamScratchpadTypeScript } from "./validator";
import { PAM_SCRATCHPAD_CONTRACT_VERSION, type PamScratchpadDiagnostic, type PamScratchpadMode, type PamScratchpadOperationKind, type PamScratchpadOperationMetadata, type PamScratchpadPreview, type PamScratchpadPreviewOptions } from "./types";

const SCRATCHPAD_OPS = new Set<PamScratchpadOperationKind>(["defineAgent", "agent", "parallel", "pipeline", "phase", "log", "evidence", "evidenceRefs", "outputOnly"]);

function loc(source: ts.SourceFile, node: ts.Node) {
  const p = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { line: p.line + 1, column: p.character + 1 };
}

function stringLiteralArg(node: ts.CallExpression, index: number): string | undefined {
  const arg = node.arguments[index];
  return arg && ts.isStringLiteralLike(arg) ? arg.text : undefined;
}

function objectLiteralStringProp(expr: ts.Expression | undefined, key: string): string | undefined {
  if (!expr || !ts.isObjectLiteralExpression(expr)) return undefined;
  for (const prop of expr.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    if (propertyText(prop.name) !== key) continue;
    return ts.isStringLiteralLike(prop.initializer) ? prop.initializer.text : undefined;
  }
  return undefined;
}

function propertyText(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return undefined;
}

function stringProp(options: ts.Expression | undefined, key: string): string | undefined {
  return objectLiteralStringProp(options, key);
}

function modeProp(options: ts.Expression | undefined): PamScratchpadMode | undefined {
  const mode = stringProp(options, "mode");
  return mode === "read" || mode === "verify" || mode === "write" ? mode : undefined;
}

function ctxMember(expr: ts.Expression): PamScratchpadOperationKind | undefined {
  if (!ts.isPropertyAccessExpression(expr)) return undefined;
  if (!ts.isIdentifier(expr.expression) || expr.expression.text !== "ctx") return undefined;
  const name = expr.name.text as PamScratchpadOperationKind;
  return SCRATCHPAD_OPS.has(name) ? name : undefined;
}

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => typeof value === "string" && value.length > 0))];
}

function inlineAgentIdFor(kind: PamScratchpadOperationKind, node: ts.CallExpression): string | undefined {
  if (kind === "defineAgent") return stringLiteralArg(node, 0) ?? objectLiteralStringProp(node.arguments[0], "id");
  if (kind === "agent") return objectLiteralStringProp(node.arguments[0], "id") ?? stringLiteralArg(node, 0);
  return undefined;
}

function inlineAgentPolicyFor(kind: PamScratchpadOperationKind, node: ts.CallExpression): string | undefined {
  const first = node.arguments[0];
  if (kind === "defineAgent") {
    const spec = first && ts.isObjectLiteralExpression(first) ? first : node.arguments[1];
    return resolveScratchpadPolicy(stringProp(spec, "policy"), modeProp(spec));
  }
  if (kind === "agent") {
    const options = node.arguments[2];
    return stringProp(first, "policy")
      ?? stringProp(options, "policy")
      ?? policyForScratchpadMode(modeProp(first))
      ?? policyForScratchpadMode(modeProp(options));
  }
  return undefined;
}

function optionsArgFor(kind: PamScratchpadOperationKind, node: ts.CallExpression): ts.Expression | undefined {
  if (kind === "agent") return node.arguments[2];
  if (kind === "defineAgent") return node.arguments[1];
  if (kind === "parallel") return node.arguments[1];
  return undefined;
}

function unwrapAwaitOrParens(expr: ts.Expression | undefined): ts.Expression | undefined {
  let current = expr;
  while (current && (ts.isAwaitExpression(current) || ts.isParenthesizedExpression(current))) current = current.expression;
  return current;
}

function isCtxMemberCall(expr: ts.Expression | undefined, member: PamScratchpadOperationKind): boolean {
  const unwrapped = unwrapAwaitOrParens(expr);
  return !!unwrapped && ts.isCallExpression(unwrapped) && ctxMember(unwrapped.expression) === member;
}

function isAgentResultInitializer(expr: ts.Expression | undefined): boolean {
  const unwrapped = unwrapAwaitOrParens(expr);
  if (!unwrapped || !ts.isCallExpression(unwrapped)) return false;
  if (ctxMember(unwrapped.expression) === "agent") return true;
  if (ts.isPropertyAccessExpression(unwrapped.expression) && unwrapped.expression.name.text === "run") return isCtxMemberCall(unwrapped.expression.expression, "agent");
  return false;
}

function expressionUsesFullAgentResult(expr: ts.Expression | undefined, agentResultVariables: Set<string>): boolean {
  const unwrapped = unwrapAwaitOrParens(expr);
  if (!unwrapped) return false;
  if (ts.isIdentifier(unwrapped)) return agentResultVariables.has(unwrapped.text);
  if (ts.isPropertyAccessExpression(unwrapped)) return false;
  if (isCtxMemberCall(unwrapped, "outputOnly")) return false;
  if (ts.isObjectLiteralExpression(unwrapped)) {
    return unwrapped.properties.some(prop => {
      if (ts.isShorthandPropertyAssignment(prop)) return agentResultVariables.has(prop.name.text);
      if (ts.isPropertyAssignment(prop)) return expressionUsesFullAgentResult(prop.initializer, agentResultVariables);
      return false;
    });
  }
  if (ts.isArrayLiteralExpression(unwrapped)) return unwrapped.elements.some(element => expressionUsesFullAgentResult(element, agentResultVariables));
  return false;
}

export async function buildPamScratchpadPreview(ctx: ServiceContext, sourceText: string, options: PamScratchpadPreviewOptions = {}): Promise<PamScratchpadPreview> {
  const validation = validatePamScratchpadTypeScript(sourceText);
  const source = ts.createSourceFile("pam-scratchpad.ts", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const operations: PamScratchpadOperationMetadata[] = [];
  const warnings: PamScratchpadDiagnostic[] = [];
  const agentResultVariables = new Set<string>();

  function visit(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isAgentResultInitializer(node.initializer)) agentResultVariables.add(node.name.text);
    if (ts.isCallExpression(node)) {
      const kind = ctxMember(node.expression);
      if (kind) {
        const operation: PamScratchpadOperationMetadata = { kind, ...loc(source, node) };
        if (kind === "agent" || kind === "defineAgent") {
          const agentId = inlineAgentIdFor(kind, node);
          operation.agentId = agentId;
          operation.inline = kind === "defineAgent" || Boolean(node.arguments[0] && ts.isObjectLiteralExpression(node.arguments[0]));
          operation.dynamic = !agentId;
          if (!agentId) warnings.push({ severity: "warning", code: "dynamic_agent", message: `ctx.${kind} uses a dynamic agent id; registry existence cannot be checked.`, ...loc(source, node) });
          if (kind === "agent" && expressionUsesFullAgentResult(node.arguments[1], agentResultVariables)) warnings.push({ severity: "warning", code: "full_child_result_handoff", message: "ctx.agent input appears to include a full child result object; pass child.output or ctx.outputOnly(child) to avoid raw metadata and prompt/policy bloat.", ...loc(source, node) });
          operation.policy = inlineAgentPolicyFor(kind, node);
        }
        const opts = optionsArgFor(kind, node);
        operation.policy ??= resolveScratchpadPolicy(stringProp(opts, "policy"), modeProp(opts));
        operation.label = stringProp(opts, "label") ?? stringProp(node.arguments[0], "label");
        operations.push(operation);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);

  const known = new Set([
    ...(await listTypedRegistryAgentsService(ctx)).map((agent: any) => String(agent.id)),
    ...(await listAgentsService(ctx)).map((agent: any) => String(agent.agentId))
  ]);
  const inlineAgents = unique(operations.filter(o => o.inline).map(o => o.agentId));
  const inlineKnown = new Set(inlineAgents);
  const agents = unique(operations.filter(o => o.kind === "agent").map(o => o.agentId));
  const missingAgents = agents.filter(id => !inlineKnown.has(id) && !known.has(id));
  for (const id of missingAgents) warnings.push({ severity: "warning", code: "missing_agent", message: `Referenced agent '${id}' is not registered.` });
  const policies = unique([resolveScratchpadPolicy(options.policy, options.mode), ...operations.map(o => o.policy)]);
  const labels = unique(operations.map(o => o.label));
  const flowShape = [...new Set(operations.map(o => o.kind))];

  return {
    contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
    ok: validation.ok && missingAgents.length === 0,
    sourceHash: validation.sourceHash,
    operations,
    agents,
    inlineAgents,
    missingAgents,
    policies,
    labels,
    flowShape,
    warnings,
    validation
  };
}
