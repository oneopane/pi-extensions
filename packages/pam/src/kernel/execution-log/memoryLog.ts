import type { Json } from "../../types";
import { createPamExecutionEvent, dedupePamExecutionEvents, matchesPamExecutionEventFilter, type PamExecutionEvent, type PamExecutionEventFilter, type PamExecutionEventType, type PamExecutionLogAppendOptions } from "../events";
import type { PamExecutionLog } from "./types";

export class InMemoryPamExecutionLog implements PamExecutionLog {
  private readonly events: PamExecutionEvent[] = [];

  async append<TPayload extends Json = Json>(eventType: PamExecutionEventType, payload?: TPayload, options: PamExecutionLogAppendOptions<TPayload> = {}) {
    const event = createPamExecutionEvent(eventType, {
      ...options,
      payload: (payload ?? options.payload ?? null) as TPayload,
      entryRef: options.entryRef ?? { backend: "memory", entryId: options.eventId ?? "" }
    });
    event.entryRef = { ...event.entryRef, backend: "memory", entryId: event.entryRef?.entryId || event.eventId };

    const existing = this.events.find(candidate => candidate.eventId === event.eventId);
    if (existing?.entryRef) return existing.entryRef;
    this.events.push(event);
    return event.entryRef;
  }

  async read(filter: PamExecutionEventFilter = {}): Promise<PamExecutionEvent[]> {
    return dedupePamExecutionEvents(this.events).filter(event => matchesPamExecutionEventFilter(event, filter));
  }
}
