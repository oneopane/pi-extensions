import ts from "typescript";
import { listAgentsService, listTypedRegistryAgentsService, type ServiceContext } from "../services";
import { validatePamScratchpadTypeScript } from "./validator";
import { PAM_SCRATCHPAD_CONTRACT_VERSION, type PamScratchpadDiagnostic, type PamScratchpadOperationKind, type PamScratchpadOperationMetadata, type PamScratchpadPreview, type PamScratchpadPreviewOptions } from "./types";

const SCRATCHPAD_OPS = new Set<PamScratchpadOperationKind>(["agent", "parallel", "pipeline", "phase", "log", "evidence", "evidenceRefs"]);

function loc(source: ts.SourceFile, node: ts.Node) {
  const p = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { line: p.line + 1, column: p.character + 1 };
}

function stringLiteralArg(node: ts.CallExpression, index: number): string | undefined {
  const arg = node.arguments[index];
  return arg && ts.isStringLiteralLike(arg) ? arg.text : undefined;
}

function propertyText(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return undefined;
}

function stringProp(options: ts.Expression | undefined, key: string): string | undefined {
  if (!options || !ts.isObjectLiteralExpression(options)) return undefined;
  for (const prop of options.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    if (propertyText(prop.name) !== key) continue;
    return ts.isStringLiteralLike(prop.initializer) ? prop.initializer.text : undefined;
  }
  return undefined;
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

function optionsArgFor(kind: PamScratchpadOperationKind, node: ts.CallExpression): ts.Expression | undefined {
  if (kind === "agent") return node.arguments[2];
  if (kind === "parallel") return node.arguments[1];
  return undefined;
}

export async function buildPamScratchpadPreview(ctx: ServiceContext, sourceText: string, options: PamScratchpadPreviewOptions = {}): Promise<PamScratchpadPreview> {
  const validation = validatePamScratchpadTypeScript(sourceText);
  const source = ts.createSourceFile("pam-scratchpad.ts", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const operations: PamScratchpadOperationMetadata[] = [];
  const warnings: PamScratchpadDiagnostic[] = [];

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const kind = ctxMember(node.expression);
      if (kind) {
        const operation: PamScratchpadOperationMetadata = { kind, ...loc(source, node) };
        if (kind === "agent") {
          const agentId = stringLiteralArg(node, 0);
          operation.agentId = agentId;
          operation.dynamic = !agentId;
          if (!agentId) warnings.push({ severity: "warning", code: "dynamic_agent", message: "ctx.agent uses a dynamic agent id; registry existence cannot be checked.", ...loc(source, node) });
        }
        const opts = optionsArgFor(kind, node);
        operation.policy = stringProp(opts, "policy");
        operation.label = stringProp(opts, "label");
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
  const agents = unique(operations.map(o => o.agentId));
  const missingAgents = agents.filter(id => !known.has(id));
  for (const id of missingAgents) warnings.push({ severity: "warning", code: "missing_agent", message: `Referenced agent '${id}' is not registered.` });
  const policies = unique([options.policy, ...operations.map(o => o.policy)]);
  const labels = unique(operations.map(o => o.label));
  const flowShape = [...new Set(operations.map(o => o.kind))];

  return {
    contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
    ok: validation.ok && missingAgents.length === 0,
    sourceHash: validation.sourceHash,
    operations,
    agents,
    missingAgents,
    policies,
    labels,
    flowShape,
    warnings,
    validation
  };
}
