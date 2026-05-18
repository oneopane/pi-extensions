import type { Json } from "../../types";
import { createPamExecutionEvent, type PamExecutionEventFilter, type PamExecutionEventType, type PamExecutionLogAppendOptions } from "../events";
import type { PamExecutionLog } from "./types";
import { readPamExecutionEventsFromSession, type PamReadableSessionLike } from "./branch";

export interface PamPiAppendEntryHost {
  /** Documented Pi SessionManager API for durable custom entries. */
  appendCustomEntry?<T = unknown>(customType: string, data?: T): void | string;
  /** Legacy/test adapter shape kept for backward compatibility. */
  appendEntry?<T = unknown>(customType: string, data?: T): void | string;
}

export interface PiSessionExecutionLogOptions {
  appendHost?: PamPiAppendEntryHost;
  session?: PamReadableSessionLike | (() => PamReadableSessionLike | undefined);
}

function resolveSession(session: PiSessionExecutionLogOptions["session"]): PamReadableSessionLike | undefined {
  return typeof session === "function" ? session() : session;
}

export class PiSessionExecutionLog implements PamExecutionLog {
  constructor(private readonly options: PiSessionExecutionLogOptions) {}

  async append<TPayload extends Json = Json>(eventType: PamExecutionEventType, payload?: TPayload, options: PamExecutionLogAppendOptions<TPayload> = {}) {
    const session = resolveSession(this.options.session);
    const existing = session ? readPamExecutionEventsFromSession(session, { branch: "all", eventIds: options.eventId ? [options.eventId] : undefined })[0] : undefined;
    if (existing?.entryRef) return existing.entryRef;

    const event = createPamExecutionEvent(eventType, {
      ...options,
      payload: (payload ?? options.payload ?? null) as TPayload,
      entryRef: {
        backend: "pi-session",
        entryId: options.eventId ?? "",
        sessionId: session?.getSessionId?.(),
        sessionFile: session?.getSessionFile?.(),
        branchLeafId: session?.getLeafId?.(),
        customType: eventType,
        ...options.entryRef
      }
    });
    event.entryRef = { ...event.entryRef, backend: "pi-session", entryId: event.entryRef?.entryId || event.eventId, customType: eventType };

    const appendCustomEntry = this.options.appendHost?.appendCustomEntry ?? this.options.appendHost?.appendEntry;
    if (!appendCustomEntry) throw new Error("PiSessionExecutionLog append requires an appendHost with appendCustomEntry");
    const appendedId = appendCustomEntry.call(this.options.appendHost, eventType, event);
    if (typeof appendedId === "string") event.entryRef.entryId = appendedId;
    return event.entryRef;
  }

  async read(filter: PamExecutionEventFilter = {}) {
    const session = resolveSession(this.options.session);
    if (!session) return [];
    return readPamExecutionEventsFromSession(session, filter);
  }
}
