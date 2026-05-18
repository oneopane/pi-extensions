import { randomUUID } from "node:crypto";
import type { Json } from "../../types";
import {
  PAM_EXECUTION_EVENT_SCHEMA_VERSION,
  PAM_EXECUTION_EVENT_TYPES,
  type PamExecutionEvent,
  type PamExecutionEventFilter,
  type PamExecutionEventInput,
  type PamExecutionEventType
} from "./types";

export function createPamExecutionEvent<TPayload extends Json = Json>(
  eventType: PamExecutionEventType,
  input: PamExecutionEventInput<TPayload> = {}
): PamExecutionEvent<TPayload> {
  return {
    schemaVersion: PAM_EXECUTION_EVENT_SCHEMA_VERSION,
    eventId: input.eventId ?? `pam-event-${randomUUID()}`,
    eventType,
    timestamp: input.timestamp ?? new Date().toISOString(),
    payload: (input.payload ?? null) as TPayload,
    causality: input.causality,
    entryRef: input.entryRef,
    eventSchemaVersion: input.eventSchemaVersion ?? 1
  };
}

export function isKnownPamExecutionEventType(eventType: string): boolean {
  return (PAM_EXECUTION_EVENT_TYPES as readonly string[]).includes(eventType);
}

export function validatePamExecutionEvent(value: unknown): string[] {
  const issues: string[] = [];
  const record = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  if (!record) return ["event must be an object"];
  if (record.schemaVersion !== PAM_EXECUTION_EVENT_SCHEMA_VERSION) issues.push("schemaVersion must be pam.execution.event.v1");
  if (typeof record.eventId !== "string" || !record.eventId) issues.push("eventId must be a non-empty string");
  if (typeof record.eventType !== "string" || !record.eventType.startsWith("pam.")) issues.push("eventType must be a pam.* string");
  if (typeof record.timestamp !== "string" || Number.isNaN(Date.parse(record.timestamp))) issues.push("timestamp must be an ISO date string");
  if (!("payload" in record)) issues.push("payload is required");
  if (record.eventSchemaVersion !== undefined && (!Number.isInteger(record.eventSchemaVersion) || Number(record.eventSchemaVersion) < 1)) issues.push("eventSchemaVersion must be a positive integer");
  return issues;
}

export function assertPamExecutionEvent(value: unknown): PamExecutionEvent {
  const issues = validatePamExecutionEvent(value);
  if (issues.length) throw new Error(`Invalid PAM execution event: ${issues.join(", ")}`);
  return value as PamExecutionEvent;
}

export function matchesPamExecutionEventFilter(event: PamExecutionEvent, filter: PamExecutionEventFilter = {}): boolean {
  if (filter.eventIds && !filter.eventIds.includes(event.eventId)) return false;
  if (filter.eventTypes && !filter.eventTypes.includes(event.eventType)) return false;
  if (filter.eventTypePrefix && !event.eventType.startsWith(filter.eventTypePrefix)) return false;
  if (filter.programRunId && event.causality?.programRunId !== filter.programRunId) return false;
  if (filter.nodeRunId && event.causality?.nodeRunId !== filter.nodeRunId) return false;
  if (filter.activeEntryIds && event.entryRef?.entryId) {
    const active = filter.activeEntryIds instanceof Set ? filter.activeEntryIds : new Set(filter.activeEntryIds);
    if (!active.has(event.entryRef.entryId)) return false;
  }
  return true;
}

export function dedupePamExecutionEvents(events: Iterable<PamExecutionEvent>): PamExecutionEvent[] {
  const seen = new Set<string>();
  const result: PamExecutionEvent[] = [];
  for (const event of events) {
    if (seen.has(event.eventId)) continue;
    seen.add(event.eventId);
    result.push(event);
  }
  return result.sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.eventId.localeCompare(b.eventId));
}
