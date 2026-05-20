import { readFile } from "node:fs/promises";
import { parsePiSession } from "../sessionParser";
import type { SessionSearchParams } from "@oneopane/shared/improvement";
import type { ServiceContext } from "./context";
import { createPamImprovementKitForServices } from "../integrations/improvementKit";

export interface PamLogContext { sessionPath?: string; actorId?: string }
export function nowIso(): string { return new Date().toISOString(); }
export async function tailJsonlFile(path: string, n = 10): Promise<Record<string, unknown>[]> { const text = await readFile(path, "utf8").catch(() => ""); return text.trim().split("\n").filter(Boolean).slice(-n).map(line => JSON.parse(line)); }
export async function parseSessionService(sessionPath: string) { return parsePiSession(sessionPath); }

export async function sessionFindService(_ctx: ServiceContext, request: SessionSearchParams & { record?: boolean }, _log: PamLogContext = {}) {
  const kit = createPamImprovementKitForServices();
  return kit.evidence.searchSessions({ ...request, domain: "pam", record: request.record });
}
