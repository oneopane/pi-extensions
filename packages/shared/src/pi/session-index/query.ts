import { resolve } from "node:path";
import type { PiSessionIndexAliases, PiSessionIndexRecord, PiSessionIndexState, PiSessionQuery, PiSessionRef } from "./types";

function pushAlias(target: Record<string, string[]>, key: string | undefined, realPath: string): void {
  if (!key) return;
  target[key] ??= [];
  if (!target[key].includes(realPath)) target[key].push(realPath);
}

export function buildPiSessionIndexAliases(recordsByRealPath: Record<string, PiSessionIndexRecord>): PiSessionIndexAliases {
  const aliases: PiSessionIndexAliases = { bySessionId: {}, byOwnerId: {}, byNamespace: {}, byCwd: {}, byParentSession: {} };
  for (const [realPath, record] of Object.entries(recordsByRealPath)) {
    pushAlias(aliases.bySessionId, record.sessionId, realPath);
    pushAlias(aliases.byOwnerId, record.ownerId, realPath);
    pushAlias(aliases.byNamespace, record.namespace, realPath);
    pushAlias(aliases.byCwd, record.cwd, realPath);
    pushAlias(aliases.byParentSession, record.parentSession, realPath);
  }
  return aliases;
}

function time(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function samePath(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  return a === b || resolve(a) === resolve(b);
}

function matchesLabels(record: PiSessionIndexRecord, labels: Record<string, string> | undefined): boolean {
  if (!labels) return true;
  const existing = record.labels ?? {};
  return Object.entries(labels).every(([key, value]) => existing[key] === value);
}

function matchesQuery(record: PiSessionIndexRecord, query: PiSessionQuery): boolean {
  if (query.sessionFile && !samePath(record.sessionFile, query.sessionFile) && !samePath(record.realSessionFile, query.sessionFile)) return false;
  if (query.realSessionFile && !samePath(record.realSessionFile, query.realSessionFile) && !samePath(record.sessionFile, query.realSessionFile)) return false;
  if (query.sessionId && record.sessionId !== query.sessionId) return false;
  if (query.cwd && record.cwd !== query.cwd) return false;
  if (query.namespace && record.namespace !== query.namespace) return false;
  if (query.ownerKind && record.ownerKind !== query.ownerKind) return false;
  if (query.ownerId && record.ownerId !== query.ownerId) return false;
  if (query.purpose && record.purpose !== query.purpose) return false;
  if (query.parentSession && record.parentSession !== query.parentSession) return false;
  if (query.status) {
    const statuses = Array.isArray(query.status) ? query.status : [query.status];
    if (!statuses.includes(record.status)) return false;
  }
  if (!matchesLabels(record, query.labels)) return false;
  if (query.modifiedSince && time(record.modifiedAt) < time(query.modifiedSince instanceof Date ? query.modifiedSince.toISOString() : query.modifiedSince)) return false;
  if (query.modifiedUntil && time(record.modifiedAt) > time(query.modifiedUntil instanceof Date ? query.modifiedUntil.toISOString() : query.modifiedUntil)) return false;
  return true;
}

function sortRecords(records: PiSessionIndexRecord[], sort: PiSessionQuery["sort"] = "modified-desc"): PiSessionIndexRecord[] {
  const copy = [...records];
  copy.sort((a, b) => {
    switch (sort) {
      case "modified-asc": return time(a.modifiedAt) - time(b.modifiedAt);
      case "created-desc": return time(b.createdAt) - time(a.createdAt) || time(b.modifiedAt) - time(a.modifiedAt);
      case "created-asc": return time(a.createdAt) - time(b.createdAt) || time(a.modifiedAt) - time(b.modifiedAt);
      case "modified-desc":
      default: return time(b.modifiedAt) - time(a.modifiedAt);
    }
  });
  return copy;
}

export function queryPiSessionIndexState(state: PiSessionIndexState, query: PiSessionQuery = {}): PiSessionIndexRecord[] {
  const records = Object.values(state.recordsByRealPath).filter(record => matchesQuery(record, query));
  const sorted = sortRecords(records, query.sort);
  return query.limit && query.limit > 0 ? sorted.slice(0, Math.floor(query.limit)) : sorted;
}

function refLooksLikePath(ref: string): boolean {
  return ref.endsWith(".jsonl") || ref.includes("/") || ref.includes("\\") || ref.startsWith("~");
}

export function resolvePiSessionIndexStateRef(state: PiSessionIndexState, ref: PiSessionRef): PiSessionIndexRecord | undefined {
  if (typeof ref === "string") {
    if (refLooksLikePath(ref)) {
      return queryPiSessionIndexState(state, { sessionFile: ref, limit: 1 })[0];
    }
    return queryPiSessionIndexState(state, { sessionId: ref, limit: 1 })[0]
      ?? queryPiSessionIndexState(state, { ownerId: ref, limit: 1 })[0];
  }
  if (ref.sessionFile || ref.realSessionFile) return queryPiSessionIndexState(state, { sessionFile: ref.sessionFile ?? ref.realSessionFile, realSessionFile: ref.realSessionFile, limit: 1 })[0];
  if (ref.sessionId) return queryPiSessionIndexState(state, { sessionId: ref.sessionId, limit: 1 })[0];
  return queryPiSessionIndexState(state, { ...ref, limit: 1 })[0];
}
