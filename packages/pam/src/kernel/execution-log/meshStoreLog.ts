import { readFile } from "node:fs/promises";
import type { MeshStore } from "../../store";
import type { Json, MeshEvent } from "../../types";
import { assertPamExecutionEvent, createPamExecutionEvent, dedupePamExecutionEvents, matchesPamExecutionEventFilter, type PamExecutionEvent, type PamExecutionEventFilter, type PamExecutionEventType, type PamExecutionLogAppendOptions } from "../events";
import type { PamExecutionLog } from "./types";

function eventFromMeshOutput(output: unknown): PamExecutionEvent | undefined {
  try { return assertPamExecutionEvent(output); } catch { return undefined; }
}

export class MeshStoreExecutionLog implements PamExecutionLog {
  constructor(private readonly store: MeshStore) {}

  async append<TPayload extends Json = Json>(eventType: PamExecutionEventType, payload?: TPayload, options: PamExecutionLogAppendOptions<TPayload> = {}) {
    if (options.eventId) {
      const existing = (await this.read({ branch: "all", eventIds: [options.eventId] }))[0];
      if (existing?.entryRef) return existing.entryRef;
    }
    const event = createPamExecutionEvent(eventType, {
      ...options,
      payload: (payload ?? options.payload ?? null) as TPayload,
      entryRef: { backend: "mesh-store", entryId: options.eventId ?? "", ...options.entryRef }
    });
    event.entryRef = { ...event.entryRef, backend: "mesh-store", entryId: event.entryRef?.entryId || event.eventId, customType: eventType };
    const runId = event.causality?.programRunId ?? event.causality?.runId;
    await this.store.record("pam.execution.event", [event], {
      ...(runId ? { runId } : {}),
      inputs: [{ eventType, eventId: event.eventId }],
      causality: { runId, taskId: event.causality?.taskId }
    });
    return event.entryRef;
  }

  async read(filter: PamExecutionEventFilter = {}): Promise<PamExecutionEvent[]> {
    const text = await readFile(this.store.eventsPath, "utf8").catch(() => "");
    const events: PamExecutionEvent[] = [];
    for (const line of text.split("\n").filter(Boolean)) {
      const mesh = JSON.parse(line) as MeshEvent;
      if (mesh.eventType !== "pam.execution.event") continue;
      for (const output of mesh.outputs ?? []) {
        const event = eventFromMeshOutput(output);
        if (event) events.push(event);
      }
    }
    return dedupePamExecutionEvents(events).filter(event => matchesPamExecutionEventFilter(event, filter));
  }
}
