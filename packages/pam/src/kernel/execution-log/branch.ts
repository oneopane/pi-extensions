import { assertPamExecutionEvent, dedupePamExecutionEvents, matchesPamExecutionEventFilter, type PamExecutionEvent, type PamExecutionEventFilter } from "../events";

export interface PamSessionEntryLike {
  type: string;
  id?: string;
  parentId?: string | null;
  timestamp?: string;
  customType?: string;
  data?: unknown;
}

export interface PamReadableSessionLike {
  getEntries(): PamSessionEntryLike[];
  getBranch(fromId?: string): PamSessionEntryLike[];
  getLeafId?(): string | null;
  getSessionId?(): string;
  getSessionFile?(): string | undefined;
}

export function isPamExecutionCustomEntry(entry: PamSessionEntryLike): boolean {
  return entry.type === "custom" && typeof entry.customType === "string" && entry.customType.startsWith("pam.");
}

export function pamExecutionEventFromCustomEntry(entry: PamSessionEntryLike, session?: PamReadableSessionLike): PamExecutionEvent | undefined {
  if (!isPamExecutionCustomEntry(entry)) return undefined;
  try {
    const event = assertPamExecutionEvent(entry.data);
    return {
      ...event,
      entryRef: {
        backend: "pi-session",
        entryId: entry.id ?? event.entryRef?.entryId ?? event.eventId,
        parentEntryId: entry.parentId ?? event.entryRef?.parentEntryId,
        sessionId: session?.getSessionId?.() ?? event.entryRef?.sessionId,
        sessionFile: session?.getSessionFile?.() ?? event.entryRef?.sessionFile,
        branchLeafId: session?.getLeafId?.() ?? event.entryRef?.branchLeafId,
        customType: entry.customType
      }
    };
  } catch {
    return undefined;
  }
}

export function activeBranchEntryIds(session: PamReadableSessionLike): Set<string> {
  return new Set(session.getBranch().map(entry => entry.id).filter((id): id is string => typeof id === "string"));
}

export function readPamExecutionEventsFromSession(session: PamReadableSessionLike, filter: PamExecutionEventFilter = {}): PamExecutionEvent[] {
  const branchMode = filter.branch ?? "active";
  const entries = branchMode === "all" ? session.getEntries() : session.getBranch();
  const events = entries.flatMap(entry => {
    const event = pamExecutionEventFromCustomEntry(entry, session);
    return event ? [event] : [];
  });
  const activeEntryIds = filter.activeEntryIds ?? (branchMode === "active" ? activeBranchEntryIds(session) : undefined);
  return dedupePamExecutionEvents(events).filter(event => matchesPamExecutionEventFilter(event, { ...filter, activeEntryIds }));
}
