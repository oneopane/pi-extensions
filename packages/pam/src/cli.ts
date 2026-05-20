#!/usr/bin/env bun
import { DEFAULT_STORE_DIR, MeshStore } from "./store";
import { migrateJsonStoreToSqlite } from "./core/storage/sqliteMigration";
import type { ExecutionPolicy } from "./core/types/policy";
import { addAttachmentService, annotateService, answerInquiryService, auditGatesService, auditRunService, auditSessionService, createAgentService, createInquiryService, dispatchService, drainService, enqueueTaskService, executeInquiryService, initService, linkArtifactService, listAgentsService, listInquiriesService, listRunsService, parseSessionService, queueListService, reportOperationsService, runAgentService, serviceContext, sessionFindService, setAgentStatusService, showAgentService, showRunService, statusService, tailEventsService, validateSchemaService } from "./services";

type Handler = (args: string[]) => Promise<unknown>;
const argv = process.argv.slice(2);
function value(args: string[], name: string, fallback?: string): string | undefined { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; }
function flag(args: string[], name: string): boolean { return args.includes(`--${name}`); }
function json(args: string[]): boolean { return flag(args, "json"); }
function storeFor(args: string[]): MeshStore { return new MeshStore(value(args, "store", process.env.PAM_STORE_DIR ?? DEFAULT_STORE_DIR)); }
function emit(payload: unknown, asJson: boolean): void { console.log(asJson ? JSON.stringify(payload, null, 2) : JSON.stringify(payload, null, 2)); }
function isFailedResult(payload: unknown): boolean {
  const p = payload as any;
  if (!p || typeof p !== "object") return false;
  if (p.timedOut || ("exitCode" in p && p.exitCode !== 0)) return true;
  if (Array.isArray(p.results)) return p.results.some(isFailedResult);
  return false;
}
function policy(args: string[]): ExecutionPolicy { const ext = value(args, "extensions") as any; const tools = value(args, "tools-policy") as any; return { extensions: ext, extensionAllowlist: value(args, "extension-allowlist")?.split(",").filter(Boolean), tools, toolAllowlist: value(args, "tool-allowlist")?.split(",").filter(Boolean), dispatchBackend: "sdk" }; }
function usage(): string { return "commands: init; agent create|enable|disable|list|show; task enqueue; dispatch; drain; status; queue list; run list|show; event tail; artifact link; schema validate; attachment add; annotate; inquiry create|answer|list; session parse|find; audit session|run|gates|status; report operations|status; sqlite migrate; replay"; }
function fail(message: string, code: number): never { console.error(message); process.exit(code); }
function required(v: string | undefined, name: string): string { if (!v) fail(`missing --${name}`, 64); return v; }
function normalize(argv: string[]): [string, string[]] { const [a, b, ...rest] = argv; const aliases: Record<string, string> = { "agent:create": "agent create", "agent:enable": "agent enable", "agent:disable": "agent disable", "agents:list": "agent list", "agent:show": "agent show", "task:enqueue": "task enqueue", "queues:list": "queue list", "runs:list": "run list", "run:show": "run show", "events:tail": "event tail", "artifact:link": "artifact link" }; if (!a) return ["help", []]; if (aliases[a]) return [aliases[a], [b, ...rest].filter(Boolean)]; return [`${a}${b && !b.startsWith("--") ? ` ${b}` : ""}`, b && !b.startsWith("--") ? rest : [b, ...rest].filter(Boolean)]; }
const handlers: Record<string, Handler> = {
  "help": async () => ({ ok: true, usage: usage() }),
  "init": async args => initService(serviceContext(storeFor(args))),
  "agent create": args => createAgentService(serviceContext(storeFor(args)), { agentId: value(args, "id"), role: value(args, "role", "worker"), cwd: value(args, "cwd"), sessionPath: value(args, "session"), model: value(args, "model"), profile: value(args, "profile"), systemPrompt: value(args, "system-prompt"), maxDepth: Number(value(args, "max-depth", "3")), executionPolicy: policy(args) }),
  "agent enable": args => setAgentStatusService(serviceContext(storeFor(args)), required(value(args, "agent"), "agent"), "enabled"),
  "agent disable": args => setAgentStatusService(serviceContext(storeFor(args)), required(value(args, "agent"), "agent"), "disabled"),
  "agent list": args => listAgentsService(serviceContext(storeFor(args))),
  "agent show": args => showAgentService(serviceContext(storeFor(args)), required(value(args, "agent"), "agent")),
  "task enqueue": args => enqueueTaskService(serviceContext(storeFor(args)), { agentId: required(value(args, "agent"), "agent"), prompt: value(args, "prompt", args.filter(a => !a.startsWith("--")).join(" "))!, runId: value(args, "run"), parentTaskId: value(args, "parent-task"), attachmentIds: value(args, "attachments")?.split(",").filter(Boolean) }),
  "dispatch": args => dispatchService(serviceContext(storeFor(args)), { taskId: value(args, "task"), dryRun: flag(args, "dry-run"), timeoutMs: Number(value(args, "timeout-ms", "600000")), retryCount: Number(value(args, "retries", "0")), executionPolicy: policy(args) }).catch(error => { if (String(error?.message ?? error) === "No queued task") fail("No queued task", 66); throw error; }),
  "drain": args => drainService(serviceContext(storeFor(args)), { dryRun: flag(args, "dry-run"), timeoutMs: Number(value(args, "timeout-ms", "600000")), retryCount: Number(value(args, "retries", "0")), executionPolicy: policy(args), once: flag(args, "once") }),
  "run-agent": args => runAgentService(serviceContext(storeFor(args)), { agent: required(value(args, "agent"), "agent"), task: required(value(args, "task", args.filter(a => !a.startsWith("--")).join(" ")), "task"), cwd: value(args, "cwd"), context: value(args, "context"), mode: flag(args, "dry-run") ? "dry-run" : value(args, "mode") as any, timeoutMs: Number(value(args, "timeout-ms", "600000")), artifacts: value(args, "artifacts")?.split(",").filter(Boolean), model: value(args, "model") }),
  "status": args => statusService(serviceContext(storeFor(args))),
  "queue list": args => queueListService(serviceContext(storeFor(args))),
  "run list": args => listRunsService(serviceContext(storeFor(args))),
  "run show": args => showRunService(serviceContext(storeFor(args)), required(value(args, "run"), "run"), flag(args, "live")),
  "event tail": args => tailEventsService(serviceContext(storeFor(args)), Number(value(args, "n", "20"))),
  "artifact link": args => linkArtifactService(serviceContext(storeFor(args)), { artifactId: value(args, "id"), path: required(value(args, "path"), "path"), artifactType: value(args, "type"), mimeType: value(args, "mime") }),
  "schema validate": args => validateSchemaService(serviceContext(storeFor(args)), { schemaPath: value(args, "schema"), artifactPath: value(args, "artifact"), definition: value(args, "definition") }),
  "attachment add": args => addAttachmentService(serviceContext(storeFor(args)), { path: required(value(args, "path"), "path"), attachmentId: value(args, "id"), mimeType: value(args, "mime"), maxBytes: Number(value(args, "max-bytes", "10485760")) }),
  "annotate": args => annotateService(serviceContext(storeFor(args)), { note: required(value(args, "note", args.filter(a => !a.startsWith("--")).join(" ")), "note"), labels: required(value(args, "labels"), "labels").split(",").map(s => s.trim()).filter(Boolean), severity: value(args, "severity", "info") as any, runId: value(args, "run"), taskId: value(args, "task"), agentId: value(args, "agent"), sessionPath: value(args, "session"), artifactIds: value(args, "artifacts")?.split(",").filter(Boolean), classification: value(args, "classification") as any }),
  "inquiry create": args => createInquiryService(serviceContext(storeFor(args)), { question: required(value(args, "question", args.filter(a => !a.startsWith("--")).join(" ")), "question"), runId: value(args, "run"), taskId: value(args, "task"), agentId: value(args, "agent"), sessionPath: value(args, "session") }),
  "inquiry answer": args => answerInquiryService(serviceContext(storeFor(args)), required(value(args, "inquiry"), "inquiry"), required(value(args, "answer", args.filter(a => !a.startsWith("--")).join(" ")), "answer")),
  "inquiry execute": args => executeInquiryService(serviceContext(storeFor(args)), required(value(args, "inquiry"), "inquiry"), { invokePi: flag(args, "invoke-pi"), piBin: value(args, "pi-bin"), timeoutMs: Number(value(args, "timeout-ms", "600000")) }),
  "inquiry list": args => listInquiriesService(serviceContext(storeFor(args))),
  "session parse": args => parseSessionService(required(value(args, "session"), "session")),
  "session find": args => sessionFindService(serviceContext(storeFor(args)), { query: required(value(args, "query", args.filter(a => !a.startsWith("--")).join(" ")), "query"), root: value(args, "root"), since: value(args, "since"), until: value(args, "until"), limit: Number(value(args, "limit", "10")), maxFiles: Number(value(args, "max-files", "300")), maxBytesPerFile: Number(value(args, "max-bytes-per-file", String(256 * 1024))), record: flag(args, "record") }, { actorId: "cli" }),
  "audit session": args => auditSessionService(serviceContext(storeFor(args)), required(value(args, "session"), "session"), value(args, "out-dir")),
  "audit run": args => auditRunService(serviceContext(storeFor(args)), required(value(args, "run"), "run"), value(args, "out-dir")),
  "audit gates": async args => auditGatesService(JSON.parse(await Bun.file(required(value(args, "artifact"), "artifact")).text())),
  "audit status": async () => ({ ok: true, status: "implemented", phase: "Phase 3", steps: ["P10", "P10A", "P10B", "P10C", "P10D", "P10E", "P11", "P12", "P13"] }),
  "report operations": args => reportOperationsService(serviceContext(storeFor(args)), { outDir: value(args, "out-dir"), since: value(args, "since"), until: value(args, "until"), budgetTokens: value(args, "budget-tokens") ? Number(value(args, "budget-tokens")) : undefined, budgetCost: value(args, "budget-cost") ? Number(value(args, "budget-cost")) : undefined }),
  "report status": async () => ({ ok: true, status: "implemented", phase: "Phase 5", steps: ["P16"], sourceOfTruth: false, reports: ["operations"], liveProjection: "run show --live" }),
  "sqlite migrate": args => migrateJsonStoreToSqlite({ root: value(args, "store", process.env.PAM_STORE_DIR ?? DEFAULT_STORE_DIR), sqlitePath: value(args, "sqlite-path"), outDir: value(args, "out-dir"), verify: flag(args, "verify"), dryRun: flag(args, "dry-run") }),
  "replay": args => storeFor(args).replay()
};
const [command, args] = normalize(argv);
try { const h = handlers[command]; if (!h) fail(usage(), 64); const result = await h(args); emit(result, json(args)); if (isFailedResult(result)) process.exit(1); } catch (error) { fail(error instanceof Error ? error.message : String(error), 1); }
