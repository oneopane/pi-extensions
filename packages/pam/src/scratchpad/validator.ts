import ts from "typescript";
import { sha256Text } from "../store";
import type { PamScratchpadDiagnostic, PamScratchpadValidationResult } from "./types";

const BANNED_IDENTIFIERS = new Set(["eval", "Function", "process", "require", "global", "globalThis", "window", "document", "fetch", "XMLHttpRequest", "Bun", "Deno", "Promise", "Date", "Math", "console"]);
const BANNED_PROPERTY_NAMES = new Set(["constructor", "prototype", "__proto__", ...BANNED_IDENTIFIERS]);
const ALLOWED_CTX_MEMBERS = new Set(["input", "defineAgent", "agent", "parallel", "pipeline", "phase", "log", "evidence", "evidenceRefs", "outputOnly"]);
const RESERVED_CTX_MEMBERS = new Set(["flow", "loop", "worklist"]);
const ALLOWED_BUILDER_MEMBERS = new Set(["withPolicy", "withArtifacts", "timeout", "run"]);
const CALLBACK_CTX_MEMBERS = new Set(["parallel", "pipeline"]);

function diagnostic(source: ts.SourceFile, node: ts.Node, code: string, message: string, severity: PamScratchpadDiagnostic["severity"] = "error"): PamScratchpadDiagnostic {
  const pos = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { severity, code, message, line: pos.line + 1, column: pos.character + 1 };
}

function isDefaultAsyncFunction(node: ts.Node): node is ts.FunctionDeclaration {
  return ts.isFunctionDeclaration(node)
    && !!node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)
    && !!node.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)
    && !!node.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword);
}

function isAllowedTopLevelStatement(node: ts.Statement): boolean {
  return isDefaultAsyncFunction(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEmptyStatement(node);
}

function isCtxProperty(expr: ts.Expression, member?: string): expr is ts.PropertyAccessExpression {
  return ts.isPropertyAccessExpression(expr)
    && ts.isIdentifier(expr.expression)
    && expr.expression.text === "ctx"
    && (!member || expr.name.text === member);
}

function ctxMemberFromCallTarget(expr: ts.Expression): string | undefined {
  if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression) && expr.expression.text === "ctx") return expr.name.text;
  return undefined;
}

function isAllowedCtxCallTarget(expr: ts.Expression): boolean {
  const member = ctxMemberFromCallTarget(expr);
  return !!member && ALLOWED_CTX_MEMBERS.has(member) && member !== "input";
}

function isAllowedBuilderCallTarget(expr: ts.Expression): boolean {
  if (!ts.isPropertyAccessExpression(expr) || !ALLOWED_BUILDER_MEMBERS.has(expr.name.text)) return false;
  const base = expr.expression;
  if (ts.isCallExpression(base)) {
    if (isCtxProperty(base.expression, "agent")) return true;
    return isAllowedBuilderCallTarget(base.expression);
  }
  return false;
}

function isAllowedCallTarget(expr: ts.Expression): boolean {
  return isAllowedCtxCallTarget(expr) || isAllowedBuilderCallTarget(expr);
}

function isCallbackAncestor(node: ts.Node): boolean {
  let cursor: ts.Node | undefined = node.parent;
  while (cursor) {
    if (ts.isCallExpression(cursor)) {
      const member = ctxMemberFromCallTarget(cursor.expression);
      return !!member && CALLBACK_CTX_MEMBERS.has(member);
    }
    if (ts.isFunctionDeclaration(cursor) || ts.isSourceFile(cursor)) return false;
    cursor = cursor.parent;
  }
  return false;
}

function isDeclarationName(node: ts.Identifier): boolean {
  const p = node.parent;
  if (!p) return false;
  if ((ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isClassDeclaration(p) || ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p)) && p.name === node) return true;
  if ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isPropertySignature(p) || ts.isMethodSignature(p)) && p.name === node) return true;
  if (ts.isBindingElement(p) && p.name === node) return true;
  return false;
}

function isPropertyNameUse(node: ts.Identifier): boolean {
  const p = node.parent;
  if (!p) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === node) return true;
  if (ts.isPropertyAssignment(p) && p.name === node) return true;
  if (ts.isMethodDeclaration(p) && p.name === node) return true;
  if (ts.isPropertySignature(p) && p.name === node) return true;
  if (ts.isMethodSignature(p) && p.name === node) return true;
  return false;
}

function isTypePosition(node: ts.Node): boolean {
  let cursor: ts.Node | undefined = node.parent;
  while (cursor) {
    if (ts.isTypeNode(cursor) || ts.isInterfaceDeclaration(cursor) || ts.isTypeAliasDeclaration(cursor)) return true;
    if (ts.isExpressionStatement(cursor) || ts.isVariableStatement(cursor) || ts.isReturnStatement(cursor) || ts.isCallExpression(cursor) || ts.isFunctionDeclaration(cursor) || ts.isArrowFunction(cursor) || ts.isFunctionExpression(cursor)) return false;
    cursor = cursor.parent;
  }
  return false;
}

function collectBindingNames(name: ts.BindingName, names: string[]): void {
  if (ts.isIdentifier(name)) names.push(name.text);
  else for (const element of name.elements) if (ts.isBindingElement(element)) collectBindingNames(element.name, names);
}

function addBindingName(name: ts.BindingName, scope: Set<string>): void {
  const names: string[] = [];
  collectBindingNames(name, names);
  for (const item of names) scope.add(item);
}

function stringKey(expr: ts.Expression): string | undefined {
  return ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr) ? expr.text : undefined;
}

function validateDefaultFunction(source: ts.SourceFile, fn: ts.FunctionDeclaration | undefined, diagnostics: PamScratchpadDiagnostic[]): void {
  if (!fn) return;
  if (fn.name?.text !== "run") diagnostics.push(diagnostic(source, fn.name ?? fn, "default_export_name", "Scratchpad source must export default async function run(ctx)."));
  if (fn.parameters.length !== 1 || !ts.isIdentifier(fn.parameters[0].name) || fn.parameters[0].name.text !== "ctx") {
    diagnostics.push(diagnostic(source, fn, "default_export_signature", "Scratchpad run function must accept exactly one parameter named ctx."));
  }
}

export function validatePamScratchpadTypeScript(sourceText: string): PamScratchpadValidationResult {
  const source = ts.createSourceFile("pam-scratchpad.ts", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics: PamScratchpadDiagnostic[] = [];
  const defaultFns = source.statements.filter(isDefaultAsyncFunction);
  if (defaultFns.length !== 1) diagnostics.push({ severity: "error", code: "default_export", message: "Scratchpad must export exactly one default async function." });
  validateDefaultFunction(source, defaultFns[0], diagnostics);
  for (const statement of source.statements) {
    if (!isAllowedTopLevelStatement(statement)) diagnostics.push(diagnostic(source, statement, "top_level_disallowed", "Top-level executable statements are not allowed outside export default async function run(ctx)."));
  }

  const scopes: Array<Set<string>> = [new Set(["ctx"])] ;
  const hasLocal = (name: string) => scopes.some(scope => scope.has(name));
  const withScope = (names: string[], visitBody: () => void) => {
    scopes.unshift(new Set(names));
    try { visitBody(); }
    finally { scopes.shift(); }
  };

  function visitFunctionLike(node: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction): void {
    const names: string[] = [];
    for (const param of node.parameters) collectBindingNames(param.name, names);
    withScope(names, () => {
      if (node.body) visit(node.body);
    });
  }

  function visit(node: ts.Node): void {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;

    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node)) diagnostics.push(diagnostic(source, node, "import_disallowed", "Scratchpads may not import modules."));
    if (ts.isExportDeclaration(node)) diagnostics.push(diagnostic(source, node, "export_disallowed", "Only default async function export is allowed."));
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) diagnostics.push(diagnostic(source, node, "class_disallowed", "Class declarations are not allowed in scratchpads."));
    if (ts.isWhileStatement(node)) diagnostics.push(diagnostic(source, node, "while_disallowed", "Imperative while loops are not allowed in scratchpads; use ctx.pipeline or bounded ctx.parallel."));
    if (ts.isDoStatement(node) || ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) diagnostics.push(diagnostic(source, node, "loop_disallowed", "Imperative loops are not allowed in scratchpads; use ctx.pipeline or bounded ctx.parallel."));
    if (node.kind === ts.SyntaxKind.ThisKeyword) diagnostics.push(diagnostic(source, node, "this_disallowed", "'this' is not available in scratchpads."));

    if (ts.isFunctionDeclaration(node)) {
      if (!isDefaultAsyncFunction(node)) diagnostics.push(diagnostic(source, node, "function_disallowed", "Nested/helper functions are not allowed; use callback literals for ctx.parallel or ctx.pipeline."));
      visitFunctionLike(node);
      return;
    }

    if (ts.isFunctionExpression(node) || ts.isArrowFunction(node)) {
      if (!isCallbackAncestor(node)) diagnostics.push(diagnostic(source, node, "callback_disallowed", "Function literals are only allowed as ctx.parallel/ctx.pipeline callbacks."));
      visitFunctionLike(node);
      return;
    }

    if (ts.isVariableDeclaration(node)) {
      if (node.name) addBindingName(node.name, scopes[0]);
      if (node.initializer) visit(node.initializer);
      return;
    }

    if (ts.isIdentifier(node) && !isDeclarationName(node) && !isPropertyNameUse(node) && !isTypePosition(node)) {
      if (BANNED_IDENTIFIERS.has(node.text)) diagnostics.push(diagnostic(source, node, "identifier_disallowed", `Identifier '${node.text}' is not allowed in scratchpads.`));
      else if (!hasLocal(node.text)) diagnostics.push(diagnostic(source, node, "global_disallowed", `Global identifier '${node.text}' is not available in scratchpads.`));
    }

    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) diagnostics.push(diagnostic(source, node, "dynamic_import_disallowed", "Dynamic import() is not allowed in scratchpads."));
      if (!isAllowedCallTarget(node.expression)) diagnostics.push(diagnostic(source, node, "call_disallowed", "Function calls must use the constrained ctx scratchpad API."));
    }

    if (ts.isNewExpression(node)) {
      if (ts.isIdentifier(node.expression) && node.expression.text === "Function") diagnostics.push(diagnostic(source, node, "new_function_disallowed", "new Function is not allowed in scratchpads."));
      else diagnostics.push(diagnostic(source, node, "new_disallowed", "Constructors are not allowed in scratchpads."));
    }

    if (ts.isPropertyAccessExpression(node)) {
      if (BANNED_PROPERTY_NAMES.has(node.name.text)) diagnostics.push(diagnostic(source, node, "property_disallowed", `Property '${node.name.text}' is not allowed in scratchpads.`));
      if (ts.isIdentifier(node.expression) && node.expression.text === "ctx") {
        if (RESERVED_CTX_MEMBERS.has(node.name.text)) diagnostics.push(diagnostic(source, node, "ctx_member_reserved", `ctx.${node.name.text} is reserved and not part of the scratchpad MVP.`));
        else if (!ALLOWED_CTX_MEMBERS.has(node.name.text)) diagnostics.push(diagnostic(source, node, "ctx_member_disallowed", `ctx.${node.name.text} is not part of the scratchpad API.`));
      }
    }

    if (ts.isElementAccessExpression(node)) {
      const key = node.argumentExpression ? stringKey(node.argumentExpression) : undefined;
      diagnostics.push(diagnostic(source, node, "computed_access_disallowed", key ? `Computed access ${JSON.stringify(key)} is not allowed in scratchpads.` : "Computed property access is not allowed in scratchpads."));
    }

    ts.forEachChild(node, visit);
  }

  for (const statement of source.statements) visit(statement);
  return { ok: diagnostics.every(d => d.severity !== "error"), diagnostics, sourceHash: sha256Text(sourceText) };
}
