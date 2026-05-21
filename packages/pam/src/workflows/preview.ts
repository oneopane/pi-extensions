import ts from "typescript";
import { listTypedRegistryAgentsService, type ServiceContext } from "../services";
import { validatePamWorkflowTypeScript } from "./tsValidator";
import type { PamWorkflowDiagnostic, PamWorkflowOperationMetadata, PamWorkflowPreview } from "./types";

const FLOW_OPS = new Set(["call", "spawn", "await", "parallel", "chain", "loop", "send"]);

function loc(source: ts.SourceFile, node: ts.Node) { const p = source.getLineAndCharacterOfPosition(node.getStart(source)); return { line: p.line + 1, column: p.character + 1 }; }
function stringLiteralArg(node: ts.CallExpression, index: number): string | undefined { const arg = node.arguments[index]; return arg && ts.isStringLiteralLike(arg) ? arg.text : undefined; }
function policyFromOptions(node: ts.CallExpression): string | undefined {
  const options = node.arguments[2] ?? node.arguments[1];
  if (!options || !ts.isObjectLiteralExpression(options)) return undefined;
  const prop = options.properties.find(p => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === "policy") as ts.PropertyAssignment | undefined;
  return prop?.initializer && ts.isStringLiteralLike(prop.initializer) ? prop.initializer.text : undefined;
}

export async function buildPamWorkflowPreview(ctx: ServiceContext, sourceText: string): Promise<PamWorkflowPreview> {
  const validation = validatePamWorkflowTypeScript(sourceText);
  const source = ts.createSourceFile("pam-workflow.ts", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const operations: PamWorkflowOperationMetadata[] = [];
  const warnings: PamWorkflowDiagnostic[] = [];

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const prop = node.expression;
      if (ts.isPropertyAccessExpression(prop.expression) && ts.isIdentifier(prop.expression.expression) && prop.expression.expression.text === "ctx" && prop.expression.name.text === "flow" && FLOW_OPS.has(prop.name.text)) {
        const kind = prop.name.text as PamWorkflowOperationMetadata["kind"];
        const agentId = ["call", "spawn", "send"].includes(kind) ? stringLiteralArg(node, 0) : undefined;
        const dynamic = ["call", "spawn", "send"].includes(kind) && !agentId;
        const policy = policyFromOptions(node);
        operations.push({ kind, agentId, policy, dynamic, ...loc(source, node) });
        if (dynamic) warnings.push({ severity: "warning", code: "dynamic_agent", message: `ctx.flow.${kind} uses a dynamic agent id; registry existence cannot be checked.`, ...loc(source, node) });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);

  const known = new Set((await listTypedRegistryAgentsService(ctx)).map((a: any) => a.id));
  const agents = [...new Set(operations.map(o => o.agentId).filter((id): id is string => !!id))];
  const missingAgents = agents.filter(id => !known.has(id));
  for (const id of missingAgents) warnings.push({ severity: "warning", code: "missing_agent", message: `Referenced agent '${id}' is not registered.` });
  const policies = [...new Set(operations.map(o => o.policy).filter((p): p is string => !!p))];
  const flowShape = [...new Set(operations.map(o => o.kind).filter((k): k is any => FLOW_OPS.has(k)))];
  return { ok: validation.ok && missingAgents.length === 0, sourceHash: validation.sourceHash, generatedTypeScript: sourceText, operations, agents, missingAgents, policies, flowShape, warnings, validation };
}
