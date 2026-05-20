import {
  allowedSessionRoot as sharedAllowedSessionRoot,
  searchSessions as sharedSearchSessions,
  sessionExcerpt as sharedSessionExcerpt
} from "@oneopane/shared/improvement";

export {
  clampInt,
  projectSessionEvent,
  redactSessionSnippet,
  sessionSearchTerms
} from "@oneopane/shared/improvement";

export type {
  JsonObject,
  SessionCoverage,
  SessionExcerptParams,
  SessionExcerptResponse,
  SessionSearchParams,
  SessionSearchResponse,
  SessionSearchResult,
  SessionSnippet
} from "@oneopane/shared/improvement";

import type { SessionExcerptParams, SessionSearchParams } from "@oneopane/shared/improvement";

export function pamSessionAllowedRoots(): string[] {
  return String(process.env.PAM_SESSION_ROOTS ?? "").split(":").filter(Boolean);
}

function withPamAllowedRoots<T extends { allowedRoots?: string[] }>(params: T): T {
  return { ...params, allowedRoots: [...pamSessionAllowedRoots(), ...(params.allowedRoots ?? [])] };
}

export function allowedSessionRoot(root?: string): Promise<string> {
  return sharedAllowedSessionRoot(root, pamSessionAllowedRoots());
}

export function searchSessions(params: SessionSearchParams) {
  return sharedSearchSessions(withPamAllowedRoots(params));
}

export function sessionExcerpt(params: SessionExcerptParams) {
  return sharedSessionExcerpt(withPamAllowedRoots(params));
}
