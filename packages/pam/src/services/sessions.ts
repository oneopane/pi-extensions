import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parsePiSession } from "../sessionParser";
import type { SessionSearchParams } from "../../../improvement-kit/src/evidence/sessionSearch";
import type { ServiceContext } from "./context";
import { createPamImprovementKitForServices } from "../integrations/improvementKit";

export interface PamLogContext { logDir?: string; sessionPath?: string; actorId?: string }
export function pamLogDir(log?: PamLogContext): string { return log?.logDir ?? "docs/plans/persistent-agent-mesh-audit-learning/logs"; }
export function pamFeedbackLegacyMirrorEnabled(): boolean { return ["1", "true", "yes", "on"].includes(String(process.env.PAM_FEEDBACK_LEGACY_MIRROR ?? "").toLowerCase()); }
export function nowIso(): string { return new Date().toISOString(); }
export async function appendJsonlFile(path: string, record: Record<string, unknown>): Promise<void> { await mkdir(join(path, ".."), { recursive: true }); await appendFile(path, JSON.stringify(record) + "\n"); }
export async function tailJsonlFile(path: string, n = 10): Promise<Record<string, unknown>[]> { const text = await readFile(path, "utf8").catch(() => ""); return text.trim().split("\n").filter(Boolean).slice(-n).map(line => JSON.parse(line)); }
export async function parseSessionService(sessionPath: string) { return parsePiSession(sessionPath); }

export async function sessionFindService(ctx: ServiceContext, request: SessionSearchParams & { record?: boolean }, log: PamLogContext = {}) {
  const kit = createPamImprovementKitForServices();
  const result = await kit.evidence.searchSessions({ ...request, domain: "pam", record: request.record });
  if (request.record && pamFeedbackLegacyMirrorEnabled()) {
    const record = { type: "session-search", id: `session-find-${Date.now()}`, createdAt: nowIso(), ...result };
    await appendJsonlFile(join(pamLogDir(log), "session-search.jsonl"), record);
    await ctx.store.record("session.search", [record], { inputs: [{ query: request.query, root: result.root, limit: result.results.length }], actor: { type: "operator", id: log.actorId ?? "pi-user" } });
  }
  return result;
}
