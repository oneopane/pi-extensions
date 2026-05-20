export * from "./types";
export * from "./parse";
export * from "./roots";
export * from "./scan";
export * from "./query";
export * from "./store";
export * from "./register";
export * from "./adapters";

import { createPiSessionIndexStore } from "./store";
import type { PiSessionIndexState, PiSessionIndexStoreOptions, PiSessionQuery, PiSessionRebuildOptions, PiSessionRef } from "./types";

export async function queryPiSessions(query: PiSessionQuery, options?: PiSessionIndexStoreOptions) {
  return createPiSessionIndexStore(options).query(query);
}

export async function resolvePiSessionRef(ref: PiSessionRef, options?: PiSessionIndexStoreOptions) {
  return createPiSessionIndexStore(options).resolve(ref);
}

export async function rebuildPiSessionIndex(options?: PiSessionRebuildOptions): Promise<PiSessionIndexState> {
  return createPiSessionIndexStore(options).rebuild(options);
}
