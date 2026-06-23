import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, relative } from "node:path";
import { withFileQueue } from "./fileQueue";
import { safeJoinForCreate } from "./paths";
import type { ResolvedGraph } from "./types";

export const LOGSEQ_MUTATION_AUDIT_PATH = "logseq/pi-mutations.jsonl";

export interface LogseqMutationAuditRecord {
  version: 1;
  timestamp: number;
  graphRoot: string;
  sessionFile?: string;
  sessionName?: string;
  leafEntryId?: string;
  toolCallId: string;
  toolName: string;
  operation: string;
  paths: string[];
  dryRun: false;
}

export interface LogseqMutationAuditInput {
  graph: ResolvedGraph;
  ctx?: unknown;
  toolCallId: string;
  toolName: string;
  operation: string;
  paths: string[];
  dryRun?: boolean;
}

export async function recordLogseqMutation(input: LogseqMutationAuditInput): Promise<LogseqMutationAuditRecord | undefined> {
  if (input.dryRun) return undefined;
  const auditPath = await safeJoinForCreate(input.graph, LOGSEQ_MUTATION_AUDIT_PATH, { createParent: true });
  const record: LogseqMutationAuditRecord = {
    version: 1,
    timestamp: Date.now(),
    graphRoot: input.graph.root,
    ...sessionMetadata(input.ctx),
    toolCallId: input.toolCallId,
    toolName: input.toolName,
    operation: input.operation,
    paths: input.paths.map((path) => relative(input.graph.root, path)),
    dryRun: false,
  };
  await withFileQueue(auditPath, async () => {
    await mkdir(dirname(auditPath), { recursive: true });
    const line = `${JSON.stringify(record)}\n`;
    const before = await readFile(auditPath, "utf8").catch(() => "");
    await writeFile(auditPath, `${before}${line}`, "utf8");
  });
  return record;
}

export async function readLogseqMutations(graph: ResolvedGraph, options: { sessionFile?: string; limit?: number } = {}) {
  const auditPath = await safeJoinForCreate(graph, LOGSEQ_MUTATION_AUDIT_PATH, { createParent: false });
  const raw = await readFile(auditPath, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  const records = raw.split(/\r?\n/u).filter(Boolean).map((line) => JSON.parse(line) as LogseqMutationAuditRecord);
  const filtered = options.sessionFile ? records.filter((record) => record.sessionFile === options.sessionFile) : records;
  const limit = options.limit ?? 25;
  return { path: auditPath, records: filtered.slice(-limit).reverse(), total: filtered.length, limit };
}

function sessionMetadata(ctx: unknown): Pick<LogseqMutationAuditRecord, "sessionFile" | "sessionName" | "leafEntryId"> {
  const anyCtx = ctx as any;
  const sessionManager = anyCtx?.sessionManager;
  return {
    sessionFile: callString(sessionManager?.getSessionFile, sessionManager),
    sessionName: callString(anyCtx?.getSessionName, anyCtx) ?? callString(sessionManager?.getSessionName, sessionManager),
    leafEntryId: callString(sessionManager?.getLeafId, sessionManager),
  };
}

function callString(fn: unknown, thisArg: unknown): string | undefined {
  if (typeof fn !== "function") return undefined;
  const value = fn.call(thisArg);
  return typeof value === "string" && value ? value : undefined;
}
