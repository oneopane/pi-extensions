import { createPiSessionIndexStore } from "./store";
import type { PiSessionAnnotateInput, PiSessionIndexRecord, PiSessionIndexStoreOptions, PiSessionLinkInput, PiSessionRegisterInput } from "./types";

export async function indexPiSessionFile(input: PiSessionRegisterInput, options?: PiSessionIndexStoreOptions): Promise<PiSessionIndexRecord> {
  return createPiSessionIndexStore(options).register(input);
}

export async function annotatePiSession(input: PiSessionAnnotateInput, options?: PiSessionIndexStoreOptions): Promise<PiSessionIndexRecord> {
  return createPiSessionIndexStore(options).annotate(input);
}

export async function linkPiSessions(input: PiSessionLinkInput, options?: PiSessionIndexStoreOptions): Promise<PiSessionIndexRecord> {
  return createPiSessionIndexStore(options).link(input);
}
