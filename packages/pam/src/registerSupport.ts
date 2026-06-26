import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { DEFAULT_STORE_DIR, MeshStore } from "./store";
import { attentionProjectionService, cachedAttentionProjectionService, serviceContext, statusSnapshotService, withServiceContextOptions } from "./services";
import { PiSessionExecutionLog } from "./kernel";

export type JsonObject = Record<string, unknown>;

const runtimeStores = new Map<string, MeshStore>();

export function getPamStore(root = process.env.PAM_STORE_DIR ?? DEFAULT_STORE_DIR, cwd = process.cwd()): MeshStore {
  const key = `${cwd}\0${root}`;
  let existing = runtimeStores.get(key);
  if (!existing) {
    existing = new MeshStore(root, cwd);
    runtimeStores.set(key, existing);
  }
  return existing;
}

export const store = () => getPamStore();
export type PamToolSurface = "compact" | "full" | "both";
export function pamToolSurface(env = process.env): PamToolSurface {
  const raw = String(env.PAM_TOOL_SURFACE ?? "compact").toLowerCase();
  return raw === "compact" || raw === "full" || raw === "both" ? raw : "compact";
}

export function safe(value: unknown): JsonObject { return value && typeof value === "object" ? value as JsonObject : {}; }
export function value(args: string[], name: string, fallback?: string): string | undefined { const eq = args.find(arg => arg.startsWith(`--${name}=`)); if (eq) return eq.slice(name.length + 3); const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; }
export function nonFlags(args: string[]): string[] { const out: string[] = []; for (let i = 0; i < args.length; i += 1) { if (args[i].startsWith("--")) { if (args[i + 1] && !args[i + 1].startsWith("--")) i += 1; } else out.push(args[i]); } return out; }
export function getSessionPath(ctx: unknown): string | undefined { const sessionManager = safe(safe(ctx).sessionManager); const getSessionFile = sessionManager.getSessionFile; return typeof getSessionFile === "function" ? getSessionFile.call(sessionManager) : undefined; }
export function serviceContextForPi(ctx: unknown) {
  const sessionManager = safe(safe(ctx).sessionManager);
  const canAppend = typeof sessionManager.appendCustomEntry === "function" || typeof sessionManager.appendEntry === "function";
  const canRead = typeof sessionManager.getEntries === "function";
  if (!canAppend || !canRead) return serviceContext(store());
  return serviceContext(store(), { executionLog: new PiSessionExecutionLog({ appendHost: sessionManager as any, session: sessionManager as any }), branch: "active" });
}
export function withPamToolServiceContext<T>(ctx: unknown, run: () => T): T {
  const scoped = serviceContextForPi(ctx);
  return withServiceContextOptions({ executionLog: scoped.executionLog, branch: scoped.branch }, run);
}
export function hasUi(ctx: unknown): boolean { return safe(ctx).hasUI === true && !!safe(ctx).ui; }
export function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = safe(safe(ctx).ui); const fn = ui.notify; const piLevel = level === "success" ? "info" : level; if (hasUi(ctx) && typeof fn === "function") fn.call(ui, message, piLevel); }
export function setStatus(ctx: unknown, key: string, value: string): void { const ui = safe(safe(ctx).ui); const fn = ui.setStatus; if (hasUi(ctx) && typeof fn === "function") fn.call(ui, key, value); }
export function setWidget(ctx: unknown, key: string, lines: string[]): void { const ui = safe(safe(ctx).ui); const fn = ui.setWidget; if (hasUi(ctx) && typeof fn === "function") fn.call(ui, key, lines); }
export function sendCustom(pi: ExtensionAPI, ctx: unknown, customType: string, content: string, details: JsonObject): void { const fn = (pi as any).sendMessage; if (hasUi(ctx) && typeof fn === "function") fn.call(pi, { customType, content, display: true, details }); }
export function commandParts(args: unknown): string[] {
  if (Array.isArray(args)) return args.map(String).filter(Boolean);
  const text = String(args ?? "").trim();
  if (!text) return [];
  const out: string[] = [];
  let current = "";
  let quote: "'" | '"' | undefined;
  let escaping = false;
  for (const ch of text) {
    if (escaping) { current += ch; escaping = false; continue; }
    if (ch === "\\") { escaping = true; continue; }
    if (quote) {
      if (ch === quote) quote = undefined;
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (/\s/.test(ch)) {
      if (current) { out.push(current); current = ""; }
      continue;
    }
    current += ch;
  }
  if (escaping) current += "\\";
  if (current) out.push(current);
  return out;
}

export function auditUsage(): string { return "Usage: /pam audit session [--session path] [--out-dir path] | /pam audit run --run id [--out-dir path] | /pam audit gates --artifact path | /pam audit report [--out-dir path] | /pam audit live --run id"; }
export function usageFeedback(): string { return "Usage: /pam fb note <text> [--session path] [--topic id] | /pam fb decision --topic id --decision text --reason text [--evidence a,b] | /pam fb list [--n 10]"; }
export function usageProtocol(): string { return "Usage: /pam fb protocol <topic> <notes...> | /pam fb iteration --worker n --validator n --reason text | /pam fb oracle --kind decision|architecture --question text --evidence a,b | /pam fb parallel --plan-id id --items a,b,c"; }
export function usageSessionFind(): string { return "Usage: /pam fb find-session <rough description> [--root path] [--limit 10] [--since yyyy-mm-dd] [--record]"; }
export function pamUsage(): string { return "Usage: /pam | /pam help [command] | /pam status [--events] | /pam inspect|open <ref> [--branch all] | /pam search [query] | /pam browse <type> [query] | /pam attention | /pam latest [run|invocation|manifest] | /pam failures | /pam monitor [ref] | /pam run [agent] [--input json] | /pam run program <id|--path path> [--input json] | /pam run show <id> | /pam run live <id> | /pam scratchpad preview|run --source-file <path> | /pam scratchpad show <programRunId> | /pam action | /pam queue | /pam dispatch [--task id] | /pam manifest <id> | /pam replay <manifest> | /pam topology|timeline|lineage <ref> | /pam policy explain <ref> | /pam registry reload|agents|programs|policies|prompts|show|approve ... | /pam fb note|decision|annotate|find-session|think|protocol|iteration|oracle|parallel ... | /pam inbox [read|ack id] | /pam interrupt <ref> | /pam resume <ref> <message> | /pam audit ... | /pam artifact link|excerpt ... | /pam schema validate ... | /pam dashboard | /pam manual | /pam doctor"; }

export const RunAgentParams = Type.Object({ agent: Type.String(), task: Type.String(), cwd: Type.Optional(Type.String()), context: Type.Optional(Type.String()), mode: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("dry-run"), Type.Literal("shadow")])), timeoutMs: Type.Optional(Type.Number()), artifacts: Type.Optional(Type.Array(Type.String())), model: Type.Optional(Type.String()) });
export const TypedRunParams = Type.Object({ agent: Type.String(), input: Type.Any(), context: Type.Optional(Type.String()), mode: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("dry-run"), Type.Literal("shadow")])), timeoutMs: Type.Optional(Type.Number()), artifacts: Type.Optional(Type.Array(Type.String())), model: Type.Optional(Type.String()), policy: Type.Optional(Type.String()) });
export const CallAgentParams = Type.Object({ ...RunAgentParams.properties, target: Type.Optional(Type.Union([Type.Literal("reuse"), Type.Literal("new"), Type.Literal("fork")])), callerAgentId: Type.Optional(Type.String()), parentInvocationId: Type.Optional(Type.String()), queuePolicy: Type.Optional(Type.Union([Type.Literal("immediate"), Type.Literal("enqueue")])) });
export const SpawnAgentParams = Type.Object({ ...RunAgentParams.properties, target: Type.Optional(Type.Union([Type.Literal("reuse"), Type.Literal("new"), Type.Literal("fork")])), callerAgentId: Type.Optional(Type.String()), parentInvocationId: Type.Optional(Type.String()) });
export const AgentStatusParams = Type.Object({ backgroundId: Type.Optional(Type.String()), invocationId: Type.Optional(Type.String()), runId: Type.Optional(Type.String()), includeResult: Type.Optional(Type.Boolean()), maxResultBytes: Type.Optional(Type.Number()) });
export const AwaitAgentParams = Type.Object({ ...AgentStatusParams.properties, timeoutMs: Type.Optional(Type.Number()), pollIntervalMs: Type.Optional(Type.Number()) });
export const InterruptAgentParams = Type.Object({ backgroundId: Type.Optional(Type.String()), invocationId: Type.Optional(Type.String()), runId: Type.Optional(Type.String()), mode: Type.Optional(Type.Union([Type.Literal("soft"), Type.Literal("hard")])), reason: Type.Optional(Type.String()) });
export const ResumeAgentParams = Type.Object({ backgroundId: Type.Optional(Type.String()), invocationId: Type.Optional(Type.String()), runId: Type.Optional(Type.String()), message: Type.String(), mode: Type.Optional(Type.Union([Type.Literal("followUp"), Type.Literal("steer"), Type.Literal("new-invocation")])), timeoutMs: Type.Optional(Type.Number()) });
export const ContextPacketSchema = Type.Union([Type.String(), Type.Object({ schemaVersion: Type.Literal("1.0.0"), artifactType: Type.Literal("pamContextPacket"), maxBytes: Type.Optional(Type.Number()), truncationPolicy: Type.Optional(Type.Union([Type.Literal("reject"), Type.Literal("truncate")])), items: Type.Array(Type.Object({ itemType: Type.Union([Type.Literal("sourceExcerpt"), Type.Literal("diff"), Type.Literal("commandOutput"), Type.Literal("agentSummary"), Type.Literal("parentAssumption")]), id: Type.Optional(Type.String()), path: Type.Optional(Type.String()), lineStart: Type.Optional(Type.Number()), lineEnd: Type.Optional(Type.Number()), sourceRevision: Type.Optional(Type.String()), generatedAt: Type.Optional(Type.String()), contentHash: Type.Optional(Type.String()), freshness: Type.Optional(Type.Union([Type.Literal("fresh"), Type.Literal("stale"), Type.Literal("unknown")])), content: Type.String() })) })]);
export const ParallelParams = Type.Object({ tasks: Type.Array(RunAgentParams), maxConcurrency: Type.Optional(Type.Number()), timeoutMs: Type.Optional(Type.Number()), evidenceRefs: Type.Optional(Type.Array(Type.String())), contextPacket: Type.Optional(ContextPacketSchema) });
export const ChainParams = Type.Object({ chain: Type.Array(RunAgentParams), maxIterations: Type.Optional(Type.Number()), stopOnFailure: Type.Optional(Type.Boolean()), evidenceRefs: Type.Optional(Type.Array(Type.String())), contextPacket: Type.Optional(ContextPacketSchema) });
export const SendMessageParams = Type.Object({ fromAgentId: Type.Optional(Type.String()), toAgentId: Type.String(), subject: Type.Optional(Type.String()), body: Type.String(), runId: Type.Optional(Type.String()), invocationId: Type.Optional(Type.String()) });
export const RegistryActionParams = Type.Object({ action: Type.Union([Type.Literal("reload"), Type.Literal("list-agents"), Type.Literal("route-agents"), Type.Literal("show-agent"), Type.Literal("list-prompts"), Type.Literal("show-prompt"), Type.Literal("list-policies"), Type.Literal("show-policy"), Type.Literal("validate")]), id: Type.Optional(Type.String()), sourcePath: Type.Optional(Type.String()), cwd: Type.Optional(Type.String()), globalRoot: Type.Optional(Type.String()), projectRoot: Type.Optional(Type.String()) });
export const CreateAgentParams = Type.Object({ source: Type.String(), agentId: Type.Optional(Type.String()), persistence: Type.Optional(Type.Union([Type.Literal("ephemeral"), Type.Literal("saved")])), trustOrigin: Type.Optional(Type.Union([Type.Literal("human-authored"), Type.Literal("agent-created"), Type.Literal("imported"), Type.Literal("project-local")])), rationale: Type.Optional(Type.String()), labels: Type.Optional(Type.Array(Type.String())), createdByInvocationId: Type.Optional(Type.String()), createdByAgentId: Type.Optional(Type.String()), saveToRegistry: Type.Optional(Type.Boolean()) });
export const EditAgentParams = Type.Object({ ...CreateAgentParams.properties, agentId: Type.String(), previousRevisionId: Type.Optional(Type.String()), mode: Type.Optional(Type.Union([Type.Literal("create"), Type.Literal("revise"), Type.Literal("supersede"), Type.Literal("split")])), supersedes: Type.Optional(Type.Array(Type.String())), splitFrom: Type.Optional(Type.String()) });
export const ApproveRevisionParams = Type.Object({ revisionId: Type.String() });

export function telemetrySummary(eventType: string, event: unknown): JsonObject {
  const e = safe(event);
  return {
    eventType,
    keys: Object.keys(e).sort(),
    agentId: typeof e.agentId === "string" ? e.agentId : undefined,
    toolName: typeof e.toolName === "string" ? e.toolName : undefined,
    toolCallId: typeof e.toolCallId === "string" ? e.toolCallId : undefined,
    turnId: typeof e.turnId === "string" ? e.turnId : undefined,
    sessionId: typeof e.sessionId === "string" ? e.sessionId : undefined
  };
}

export async function telemetry(eventType: string, event: unknown, ctx: unknown): Promise<void> {
  const sessionPath = getSessionPath(ctx);
  await store().record(`pi.extension.${eventType}`, [{ ...telemetrySummary(eventType, event), sessionPath }], { actor: { type: "system", id: "pi-extension" }, inputs: [{ eventType, sessionPath }] });
}

export function snapshotLines(snapshot: any): string[] {
  const mode = String(process.env.PAM_ATTENTION_WIDGET ?? "off").toLowerCase();
  if (mode === "off" || mode === "false" || mode === "0") return [];
  const actionable = (snapshot.attention?.items ?? []).filter((item: any) => item.status !== "resolved" && (item.severity === "critical" || item.severity === "error" || item.severity === "warn"));
  if (!actionable.length) return [];
  const summary = `attention: open=${snapshot.attention?.open ?? 0} ack=${snapshot.attention?.acknowledged ?? 0} critical=${snapshot.attention?.critical ?? 0} error=${snapshot.attention?.error ?? 0} warn=${snapshot.attention?.warn ?? 0}`;
  if (mode === "compact") return [`PAM ${summary} — /pam dashboard to review`];
  if (mode !== "verbose" && mode !== "full") return [];
  return [
    "PAM Attention",
    summary,
    ...actionable.slice(0, 5).map((item: any) => `attn ${item.severity}/${item.status} ${item.ref}: ${item.title}`)
  ];
}

export function dashboardLines(snapshot: any): string[] {
  const failures = snapshot.recentFailures?.length ? snapshot.recentFailures.map((f: any) => `fail ${f.kind}:${f.id} ${f.status ?? f.eventType ?? ""}`) : ["failures: none recent"];
  const annotations = snapshot.annotations?.length ? snapshot.annotations.slice(0, 3).map((a: any) => `note ${a.severity}/${a.classification}: ${a.note}`) : ["annotations: none recent"];
  const quiet = snapshotLines(snapshot);
  return [
    ...(quiet.length ? quiet : ["PAM attention is clear."]),
    "PAM Dashboard",
    `backend: ${snapshot.backend}  gate: ${snapshot.gateState?.status ?? "unknown"}${snapshot.gateState?.ruleId ? ` (${snapshot.gateState.ruleId})` : ""}`,
    `runs: ${snapshot.counts.runs} (${JSON.stringify(snapshot.counts.runsByStatus)})`,
    `queue: in=${snapshot.queue.inbox} out=${snapshot.queue.outbox} next=${snapshot.queue.nextTaskId ?? "none"}`,
    `active: ${snapshot.activeRun ? `${snapshot.activeRun.runId} ${snapshot.activeRun.status}` : "none"}`,
    ...failures.slice(0, 3),
    ...annotations.slice(0, 3)
  ];
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs); })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function refreshPamUi(ctx: unknown, pamContext = serviceContextForPi(ctx), options: { cheap?: boolean; timeoutMs?: number } = {}): Promise<any> {
  const attentionService = options.cheap ? cachedAttentionProjectionService : attentionProjectionService;
  const refresh = Promise.all([statusSnapshotService(pamContext), attentionService(pamContext, { limit: 5 })]);
  const [snapshot, attention] = await withTimeout(refresh, options.timeoutMs ?? (options.cheap ? 250 : 2_000), "PAM refresh busy");
  const counts = attention.reduce((acc: Record<string, number>, item: any) => { acc[item.status ?? "open"] = (acc[item.status ?? "open"] ?? 0) + 1; acc[item.severity ?? "info"] = (acc[item.severity ?? "info"] ?? 0) + 1; return acc; }, {});
  const attentionSummary = { open: counts.open ?? 0, acknowledged: counts.acknowledged ?? 0, critical: counts.critical ?? 0, error: counts.error ?? 0, warn: counts.warn ?? 0, info: counts.info ?? 0, items: attention.map(item => ({ ref: `${item.ref.type}:${item.ref.id}`, title: item.title, status: item.status, severity: item.severity, summary: item.summary })) };
  const enriched = { ...snapshot, attention: attentionSummary };
  const prefix = attentionSummary.open || attentionSummary.acknowledged ? `PAM: attention=${attentionSummary.open}/${attentionSummary.acknowledged} critical=${attentionSummary.critical} err=${attentionSummary.error} warn=${attentionSummary.warn}` : "PAM: attention clear";
  setStatus(ctx, "pam", prefix);
  setWidget(ctx, "pam", snapshotLines(enriched));
  return enriched;
}
