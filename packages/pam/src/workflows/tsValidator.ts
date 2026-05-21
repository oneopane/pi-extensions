import ts from "typescript";
import { sha256Text } from "../store";
import type { PamWorkflowDiagnostic, PamWorkflowValidationResult } from "./types";

const BANNED_IDENTIFIERS = new Set(["eval", "Function", "process", "require", "global", "globalThis", "window", "document", "fetch", "XMLHttpRequest", "Bun", "Deno"]);
const BANNED_PROPERTY_NAMES = new Set(["constructor", ...BANNED_IDENTIFIERS]);
const ALLOWED_CTX_MEMBERS = new Set(["input", "flow", "workflowId", "sourceHash", "metadata"]);
const ALLOWED_FLOW_MEMBERS = new Set(["call", "spawn", "await", "parallel", "chain", "loop", "send", "checkpoint", "pause", "resume", "cancel", "thread", "forkFrom"]);
const ALLOWED_FLOW_BUILDER_MEMBERS = new Set(["withPolicy", "withArtifacts", "timeout", "retry", "fallback", "run", "start", "step"]);

function diagnostic(source: ts.SourceFile, node: ts.Node, code: string, message: string, severity: PamWorkflowDiagnostic["severity"] = "error"): PamWorkflowDiagnostic {
  const pos = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { severity, code, message, line: pos.line + 1, column: pos.character + 1 };
}

function isDefaultAsyncFunction(node: ts.Node): boolean {
  return ts.isFunctionDeclaration(node)
    && !!node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)
    && !!node.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)
    && !!node.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword);
}

function rootIdentifier(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return rootIdentifier(expr.expression);
  if (ts.isElementAccessExpression(expr)) return rootIdentifier(expr.expression);
  if (ts.isCallExpression(expr)) return rootIdentifier(expr.expression);
  if (ts.isNewExpression(expr)) return rootIdentifier(expr.expression);
  return undefined;
}

function stringKey(expr: ts.Expression): string | undefined {
  return ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr) ? expr.text : undefined;
}

function isCtxFlowObject(expr: ts.Expression): boolean {
  return ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression) && expr.expression.text === "ctx" && expr.name.text === "flow";
}

function isAllowedCtxFlowCallTarget(expr: ts.Expression): boolean {
  if (!ts.isPropertyAccessExpression(expr)) return false;
  const name = expr.name.text;
  if (isCtxFlowObject(expr.expression)) return ALLOWED_FLOW_MEMBERS.has(name);
  if (ts.isCallExpression(expr.expression) && isAllowedCtxFlowCallTarget(expr.expression.expression)) return ALLOWED_FLOW_MEMBERS.has(name) || ALLOWED_FLOW_BUILDER_MEMBERS.has(name);
  return false;
}

function isAllowedTopLevelStatement(node: ts.Statement): boolean {
  return isDefaultAsyncFunction(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEmptyStatement(node);
}

export function validatePamWorkflowTypeScript(sourceText: string): PamWorkflowValidationResult {
  const source = ts.createSourceFile("pam-workflow.ts", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics: PamWorkflowDiagnostic[] = [];
  const defaultFns = source.statements.filter(isDefaultAsyncFunction);
  if (defaultFns.length !== 1) diagnostics.push({ severity: "error", code: "default_export", message: "Workflow must export exactly one default async function." });
  for (const statement of source.statements) {
    if (!isAllowedTopLevelStatement(statement)) diagnostics.push(diagnostic(source, statement, "top_level_disallowed", "Top-level executable statements are not allowed outside the default async workflow function."));
  }

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node)) diagnostics.push(diagnostic(source, node, "import_disallowed", "Ephemeral workflows may not import modules."));
    if (ts.isExportDeclaration(node)) diagnostics.push(diagnostic(source, node, "export_disallowed", "Only default async function export is allowed."));
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) diagnostics.push(diagnostic(source, node, "class_disallowed", "Class declarations are not allowed in ephemeral workflows."));
    if (ts.isWhileStatement(node)) diagnostics.push(diagnostic(source, node, "while_disallowed", "Unbounded while loops are not allowed; use ctx.flow.loop."));
    if (ts.isDoStatement(node) || ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) diagnostics.push(diagnostic(source, node, "loop_disallowed", "Imperative loops are not allowed in ephemeral workflows; use bounded ctx.flow.loop."));
    if (node.kind === ts.SyntaxKind.ThisKeyword) diagnostics.push(diagnostic(source, node, "this_disallowed", "'this' is not available in ephemeral workflows."));
    if (ts.isIdentifier(node) && BANNED_IDENTIFIERS.has(node.text)) diagnostics.push(diagnostic(source, node, "identifier_disallowed", `Identifier '${node.text}' is not allowed in ephemeral workflows.`));

    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) diagnostics.push(diagnostic(source, node, "dynamic_import_disallowed", "Dynamic import() is not allowed in ephemeral workflows."));
      const root = rootIdentifier(node.expression);
      if (root && BANNED_IDENTIFIERS.has(root)) diagnostics.push(diagnostic(source, node, "call_disallowed", `Calls through '${root}' are not allowed.`));
      if (!isAllowedCtxFlowCallTarget(node.expression)) diagnostics.push(diagnostic(source, node, "call_disallowed", "Function calls must use the constrained ctx.flow workflow API."));
    }

    if (ts.isNewExpression(node)) {
      const root = rootIdentifier(node.expression);
      if (root === "Function") diagnostics.push(diagnostic(source, node, "new_function_disallowed", "new Function is not allowed in ephemeral workflows."));
      else diagnostics.push(diagnostic(source, node, "new_disallowed", "Constructors are not allowed in ephemeral workflows."));
    }

    if (ts.isPropertyAccessExpression(node)) {
      if (BANNED_PROPERTY_NAMES.has(node.name.text)) diagnostics.push(diagnostic(source, node, "property_disallowed", `Property '${node.name.text}' is not allowed in ephemeral workflows.`));
      if (ts.isIdentifier(node.expression) && node.expression.text === "ctx" && !ALLOWED_CTX_MEMBERS.has(node.name.text)) {
        diagnostics.push(diagnostic(source, node, "ctx_member_disallowed", `ctx.${node.name.text} is not part of the adhoc workflow API.`));
      }
      if (isCtxFlowObject(node.expression) && !ALLOWED_FLOW_MEMBERS.has(node.name.text)) {
        diagnostics.push(diagnostic(source, node, "flow_member_disallowed", `ctx.flow.${node.name.text} is not an allowed workflow operation.`));
      }
    }

    if (ts.isElementAccessExpression(node)) {
      const key = stringKey(node.argumentExpression);
      const root = rootIdentifier(node.expression);
      if (!key || BANNED_PROPERTY_NAMES.has(key) || (root && BANNED_IDENTIFIERS.has(root))) {
        diagnostics.push(diagnostic(source, node, "computed_access_disallowed", "Computed property access is restricted in ephemeral workflows."));
      }
      if (ts.isIdentifier(node.expression) && node.expression.text === "ctx" && key && !ALLOWED_CTX_MEMBERS.has(key)) {
        diagnostics.push(diagnostic(source, node, "ctx_member_disallowed", `ctx[${JSON.stringify(key)}] is not part of the adhoc workflow API.`));
      }
      if (isCtxFlowObject(node.expression) && key && !ALLOWED_FLOW_MEMBERS.has(key)) {
        diagnostics.push(diagnostic(source, node, "flow_member_disallowed", `ctx.flow[${JSON.stringify(key)}] is not an allowed workflow operation.`));
      }
    }

    ts.forEachChild(node, visit);
  }
  visit(source);
  return { ok: diagnostics.every(d => d.severity !== "error"), diagnostics, sourceHash: sha256Text(sourceText) };
}
