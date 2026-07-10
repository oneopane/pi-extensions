import { isAbsolute, resolve, sep } from "node:path";
import type { EffectivePolicy, WorkflowGateDecision } from "../../types";
import type { MeshStore } from "../../store";
import { GovernanceRepo } from "../storage/governanceRepo";
import { isRecursiveOrchestrationTool } from "./compiler";

export interface PamPolicyDecision {
  decisionId: string;
  allowed: boolean;
  reason: string;
  severity: "info" | "warn" | "error" | "critical";
  ruleId: string;
  toolName?: string;
  eventType?: string;
  evidence?: Record<string, unknown>;
}

type JsonObject = Record<string, unknown>;
export interface RuntimeGuardRule {
  ruleId: string;
  severity: PamPolicyDecision["severity"];
  applies(event: JsonObject, effectivePolicy?: EffectivePolicy): boolean;
  reason: string;
}

function safe(value: unknown): JsonObject { return value && typeof value === "object" ? value as JsonObject : {}; }
function commandFrom(input: unknown): string { const value = safe(input).command; return typeof value === "string" ? value : ""; }
function decisionId(event: JsonObject, ruleId: string, toolName?: string): string {
  const seed = [ruleId, toolName, event.toolCallId, event.turnId, event.taskId].filter(v => typeof v === "string").join(":");
  return `policy-${seed.replace(/[^a-zA-Z0-9_.:-]/g, "-").slice(0, 96) || ruleId}`;
}
function cwdFor(policy?: EffectivePolicy): string { return String(policy?.manifestSnapshot && typeof (policy.manifestSnapshot as any).cwd === "string" ? (policy.manifestSnapshot as any).cwd : process.cwd()); }
function normalizePath(path: string, policy?: EffectivePolicy): string { return resolve(cwdFor(policy), path); }
function underRoot(path: string, roots: string[]): boolean { return roots.some(root => path === root || path.startsWith(root.endsWith(sep) ? root : `${root}${sep}`)); }
function simpleGlobMatch(path: string, pattern: string): boolean {
  const normalized = path.split(sep).join("/");
  if (pattern === ".env") return normalized === ".env" || normalized.endsWith("/.env");
  if (pattern === "**/.env") return normalized === ".env" || normalized.endsWith("/.env");
  if (pattern === "**/secrets/**") return normalized.includes("/secrets/") || normalized.startsWith("secrets/");
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*");
  return new RegExp(`^${escaped}$`).test(normalized);
}
function deniedGlob(path: string, policy?: EffectivePolicy): string | undefined {
  const absolute = path.split(sep).join("/");
  const relative = absolute.startsWith(cwdFor(policy).split(sep).join("/") + "/") ? absolute.slice(cwdFor(policy).length + 1) : absolute;
  return policy?.filesystem?.denyGlobs.find(glob => simpleGlobMatch(relative, glob) || simpleGlobMatch(absolute, glob));
}
function shellWords(text: string): string[] { return [...text.matchAll(/"([^"]*)"|'([^']*)'|([^\s]+)/g)].map(match => match[1] ?? match[2] ?? match[3] ?? "").filter(Boolean); }
function cleanShellPath(value: string): string | undefined {
  const cleaned = value.replace(/^['"]|['"]$/g, "").trim();
  if (!cleaned || cleaned === "-" || cleaned.startsWith("-") || cleaned.startsWith("$") || cleaned.includes("$(")) return undefined;
  return cleaned;
}
function bashWritePaths(command: string): string[] {
  const paths: string[] = [];
  const add = (value: string | undefined) => { const path = value ? cleanShellPath(value) : undefined; if (path) paths.push(path); };
  for (const match of command.matchAll(/(?:^|[^<])>>?\s*("[^"]+"|'[^']+'|[^\s;&|]+)/g)) add(match[1]);
  for (const match of command.matchAll(/(?:^|[;&|]\s*)(touch|mkdir|rm|cp|mv)\b([^;&|]*)/g)) {
    const commandName = match[1];
    const args = shellWords(match[2] ?? "").filter(arg => !arg.startsWith("-"));
    if (commandName === "cp" || commandName === "mv") add(args.at(-1));
    else args.forEach(add);
  }
  return [...new Set(paths)];
}
function pathsFromInput(toolName: string | undefined, input: JsonObject): string[] {
  const values: string[] = [];
  const add = (value: unknown) => { if (typeof value === "string" && value.trim()) values.push(value); };
  add(input.path); add(input.file); add(input.target); add(input.sourcePath); add(input.cwd);
  if (Array.isArray(input.paths)) input.paths.forEach(add);
  if ((toolName === "grep" || toolName === "find" || toolName === "ls") && typeof input.query === "string" && !input.path) add(".");
  if (toolName === "bash") {
    const cwd = typeof input.cwd === "string" ? input.cwd : undefined;
    if (cwd) add(cwd);
    for (const path of bashWritePaths(commandFrom(input))) add(path);
    for (const m of commandFrom(input).matchAll(/(?:^|\s)(?:cat|ls|grep|rg|find|sed|head|tail)\s+(?:-[^\s]+\s+)*([^\s;&|]+)/g)) {
      const arg = cleanShellPath(m[1] ?? "");
      if (arg && (arg.startsWith("/") || arg.startsWith(".") || arg.includes("/"))) add(arg);
    }
  }
  return [...new Set(values)].filter(p => p !== "-");
}
function accessMode(toolName: string | undefined, input: JsonObject): "read" | "write" | undefined {
  if (["read", "grep", "find", "ls"].includes(toolName ?? "")) return "read";
  if (["write", "edit"].includes(toolName ?? "")) return "write";
  if (toolName === "bash" && bashWritePaths(commandFrom(input)).length > 0) return "write";
  return undefined;
}

const PAM_JOBS_CHILD_SAFE_ACTIONS = new Set(["list", "show", "await", "logs", "reconcile"]);
function isUnsafePamJobsAction(event: JsonObject): boolean {
  if (event.toolName !== "pam_jobs") return false;
  const action = safe(event.input).action;
  return typeof action !== "string" || !PAM_JOBS_CHILD_SAFE_ACTIONS.has(action);
}
function isBlockedRecursiveOrchestrationTool(event: JsonObject): boolean {
  const toolName = typeof event.toolName === "string" ? event.toolName : undefined;
  if (!toolName || toolName === "pam_jobs") return false;
  return isRecursiveOrchestrationTool(toolName);
}
function filesystemDecision(event: JsonObject, effectivePolicy?: EffectivePolicy): Omit<PamPolicyDecision, "decisionId"> | undefined {
  if (!effectivePolicy?.filesystem) return undefined;
  const toolName = typeof event.toolName === "string" ? event.toolName : undefined;
  const input = safe(event.input);
  const mode = accessMode(toolName, input);
  if (!mode) return undefined;
  const paths = pathsFromInput(toolName, input);
  for (const rawPath of paths) {
    const normalizedPath = isAbsolute(rawPath) ? resolve(rawPath) : normalizePath(rawPath, effectivePolicy);
    const glob = deniedGlob(normalizedPath, effectivePolicy);
    if (glob) return { allowed: false, reason: `PAM policy blocks ${toolName} path matching deny glob ${glob}.`, severity: "error", ruleId: "PAM-FS-DENY-GLOB", toolName, eventType: "tool_call", evidence: { policyId: effectivePolicy.policyId, ruleId: "PAM-FS-DENY-GLOB", toolName, normalizedPath, matchedGlob: glob, inputSummary: { keys: Object.keys(safe(event.input)).sort() } } };
    const roots = mode === "read" ? effectivePolicy.filesystem.readRoots : effectivePolicy.filesystem.writeRoots;
    if (!underRoot(normalizedPath, roots)) {
      const ruleId = mode === "read" ? "PAM-FS-READ-ROOT" : "PAM-FS-WRITE-ROOT";
      return { allowed: false, reason: `PAM policy blocks ${mode} outside allowed ${mode}Roots.`, severity: "error", ruleId, toolName, eventType: "tool_call", evidence: { policyId: effectivePolicy.policyId, ruleId, toolName, normalizedPath, roots, inputSummary: { keys: Object.keys(safe(event.input)).sort() } } };
    }
  }
  return undefined;
}

export const runtimeGuardRules: RuntimeGuardRule[] = [
  { ruleId: "PAM-JOBS-UNSAFE-CHILD-ACTION", severity: "critical", reason: "PAM policy blocks mutating or unknown pam_jobs actions in child sessions.", applies(event) { return isUnsafePamJobsAction(safe(event)); } },
  { ruleId: "PAM-TOOL-RECURSIVE-ORCHESTRATION", severity: "critical", reason: "PAM policy blocks recursive orchestration tools in child sessions.", applies(event) { return isBlockedRecursiveOrchestrationTool(safe(event)); } },
  { ruleId: "PAM-TOOL-BASH-RM-RF", severity: "critical", reason: "PAM policy blocks broad recursive remove commands.", applies(event) { const e = safe(event); return e.toolName === "bash" && /\brm\s+(-rf?|--recursive)\s+\/?(?:\s|$)/i.test(commandFrom(safe(e.input))); } },
  { ruleId: "PAM-TOOL-SECRET-FILE", severity: "error", reason: "PAM policy blocks direct writes to .env files.", applies(event) { const e = safe(event); const input = safe(e.input); return (e.toolName === "write" || e.toolName === "edit") && typeof input.path === "string" && /(^|\/)\.env(?:\.|$)/.test(input.path); } }
];

const runtimeGuardImplementations = new Map(runtimeGuardRules.map(rule => [rule.ruleId, rule]));
function activeRuntimeGuards(effectivePolicy?: EffectivePolicy): RuntimeGuardRule[] {
  if (!effectivePolicy) return runtimeGuardRules;
  return effectivePolicy.runtimeGuards.map(guard => {
    const implementation = runtimeGuardImplementations.get(guard.ruleId);
    return implementation ? { ...implementation, severity: guard.severity, reason: guard.reason ?? implementation.reason } : undefined;
  }).filter((rule): rule is RuntimeGuardRule => Boolean(rule));
}

export function evaluateToolPolicy(event: unknown, effectivePolicy?: EffectivePolicy): PamPolicyDecision {
  const e = safe(event);
  const toolName = typeof e.toolName === "string" ? e.toolName : undefined;
  const fsDenied = filesystemDecision(e, effectivePolicy);
  if (fsDenied) return { decisionId: decisionId(e, fsDenied.ruleId, toolName), ...fsDenied };
  const matched = activeRuntimeGuards(effectivePolicy).find(rule => rule.applies(e, effectivePolicy));
  if (matched) return { decisionId: decisionId(e, matched.ruleId, toolName), allowed: false, reason: matched.reason, severity: matched.severity, ruleId: matched.ruleId, toolName, eventType: "tool_call", evidence: { policyId: effectivePolicy?.policyId, ruleId: matched.ruleId, toolName, inputSummary: { keys: Object.keys(safe(e.input)).sort() } } };
  return { decisionId: decisionId(e, "PAM-DEFAULT-ALLOW", toolName), allowed: true, reason: effectivePolicy ? `Allowed by compiled PAM policy ${effectivePolicy.policyId}.` : "Allowed by default PAM policy.", severity: "info", ruleId: "PAM-DEFAULT-ALLOW", toolName, eventType: "tool_call" };
}

export async function recordPolicyDecision(store: MeshStore, decision: PamPolicyDecision, event: unknown, sessionPath?: string): Promise<void> {
  const e = safe(event);
  const toolCallId = typeof e.toolCallId === "string" ? e.toolCallId : undefined;
  const turnId = typeof e.turnId === "string" ? e.turnId : undefined;
  const sessionId = typeof e.sessionId === "string" ? e.sessionId : undefined;
  const gateDecision: WorkflowGateDecision = { decisionId: decision.decisionId, gateId: decision.ruleId, status: decision.allowed ? (decision.severity === "warn" ? "warn" : "pass") : "block", severity: decision.severity, reason: decision.reason, runId: typeof e.runId === "string" ? e.runId : undefined, taskId: typeof e.taskId === "string" ? e.taskId : undefined, evidenceRefs: toolCallId ? [`toolCall:${toolCallId}`] : [], createdAt: new Date().toISOString(), metadata: { policyId: (decision.evidence as any)?.policyId, toolName: decision.toolName, sessionPath, turnId, sessionId, evidence: decision.evidence } as any };
  await new GovernanceRepo(store).recordGateDecision(gateDecision);
  await store.record("pam.gate.decision", [gateDecision], { actor: { type: "system", id: "pam-policy" }, inputs: [{ ruleId: decision.ruleId, allowed: decision.allowed, severity: decision.severity, evidence: decision.evidence }], causality: { runId: gateDecision.runId, taskId: gateDecision.taskId } });
  await store.record("policy.decision", [{ ...decision, sessionPath, toolCallId, turnId, sessionId, causedBy: { eventType: "tool_call", toolCallId, turnId, sessionId } }], { actor: { type: "system", id: "pam-policy" }, inputs: [{ eventType: decision.eventType, toolName: decision.toolName, ruleId: decision.ruleId, allowed: decision.allowed, reason: decision.reason, sessionPath, toolCallId, turnId, sessionId, evidence: decision.evidence }], causality: { runId: typeof e.runId === "string" ? e.runId : undefined, taskId: typeof e.taskId === "string" ? e.taskId : undefined } });
}
