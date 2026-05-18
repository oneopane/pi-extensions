import { randomUUID } from "node:crypto";
import type { Json } from "../../types";
import type { PamExecutionLog } from "../execution-log";
import type { ObservationEnvelopeProjection } from "./types";

export type ObservationStatus = "ok" | "failed" | "partial" | string;

export interface ObservationEnvelopeInput {
  observationId?: string;
  nodeRunId?: string;
  status?: ObservationStatus;
  summary?: string;
  modelVisibleSummary?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  childInvocationIds?: string[];
  omittedBytes?: number;
  costDelta?: number;
  confidence?: number;
  metadata?: Json;
  eventId?: string;
  timestamp?: string;
  /** Raw output is intentionally unsupported in durable observation payloads. Store it as artifact/context refs. */
  rawOutput?: never;
}

export interface ModelVisibleObservationMessage {
  role: "custom";
  customType: "pam.observation.summary";
  content: string;
  details: { observationId: string; refs: string[]; omittedBytes: number };
}

function cloneJson<T extends Json | undefined>(value: T): T { return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T; }
function compactList(values: string[], limit: number): string { return values.slice(0, limit).join(", ") + (values.length > limit ? ` +${values.length - limit} more` : ""); }
function unique(values: string[] | undefined): string[] { return [...new Set((values ?? []).filter(Boolean).map(String))]; }

export function observationPayload(input: ObservationEnvelopeInput): Json {
  const refs = unique(input.refs);
  const artifactRefs = unique(input.artifactRefs);
  const contextRefs = unique(input.contextRefs);
  const rawOutputRefs = unique(input.rawOutputRefs);
  for (const ref of [...artifactRefs, ...contextRefs, ...rawOutputRefs]) if (!refs.includes(ref)) refs.push(ref);
  return {
    observationId: input.observationId,
    status: input.status ?? "ok",
    summary: input.summary,
    modelVisibleSummary: input.modelVisibleSummary,
    refs,
    artifactRefs,
    contextRefs,
    rawOutputRefs,
    childInvocationIds: unique(input.childInvocationIds),
    omittedBytes: input.omittedBytes ?? 0,
    costDelta: input.costDelta,
    confidence: input.confidence,
    metadata: cloneJson(input.metadata)
  } as Json;
}

export function renderObservationCompact(observation: ObservationEnvelopeProjection): string {
  const summary = observation.summary ?? observation.modelVisibleSummary ?? "observation recorded";
  const refs = compactList(observation.refs, 3);
  const omitted = observation.omittedBytes ? ` · omitted=${observation.omittedBytes}B` : "";
  return `${observation.observationId} ${observation.status}: ${summary}${refs ? ` · refs=${refs}` : ""}${omitted}`;
}

export function renderObservationExpanded(observation: ObservationEnvelopeProjection): string[] {
  return [
    `Observation ${observation.observationId}`,
    `status: ${observation.status}`,
    observation.summary ? `summary: ${observation.summary}` : undefined,
    observation.modelVisibleSummary ? `model-visible summary: ${observation.modelVisibleSummary}` : undefined,
    observation.refs.length ? `refs: ${observation.refs.join(", ")}` : undefined,
    observation.rawOutputRefs.length ? `raw output refs: ${observation.rawOutputRefs.join(", ")}` : undefined,
    observation.childInvocationIds.length ? `child invocations: ${observation.childInvocationIds.join(", ")}` : undefined,
    `omitted bytes: ${observation.omittedBytes}`,
    observation.confidence !== undefined ? `confidence: ${observation.confidence}` : undefined
  ].filter((line): line is string => Boolean(line));
}

export function modelVisibleObservationMessage(observation: ObservationEnvelopeProjection): ModelVisibleObservationMessage | undefined {
  const content = observation.modelVisibleSummary;
  if (!content) return undefined;
  return { role: "custom", customType: "pam.observation.summary", content, details: { observationId: observation.observationId, refs: observation.refs, omittedBytes: observation.omittedBytes } };
}

export class DurableObservationService {
  constructor(private readonly log: PamExecutionLog) {}

  async record(programRunId: string, input: ObservationEnvelopeInput): Promise<ObservationEnvelopeProjection> {
    const observationId = input.observationId ?? `observation-${randomUUID()}`;
    const payload = observationPayload({ ...input, observationId });
    const eventId = input.eventId ?? `${programRunId}:observation.created:${observationId}`;
    await this.log.append("pam.observation.created", payload, {
      eventId,
      timestamp: input.timestamp,
      causality: { programRunId, nodeRunId: input.nodeRunId }
    });
    const p = payload as Record<string, unknown>;
    return {
      observationId,
      programRunId,
      nodeRunId: input.nodeRunId,
      status: String(p.status ?? "ok"),
      summary: typeof p.summary === "string" ? p.summary : undefined,
      modelVisibleSummary: typeof p.modelVisibleSummary === "string" ? p.modelVisibleSummary : undefined,
      refs: Array.isArray(p.refs) ? p.refs.map(String) : [],
      artifactRefs: Array.isArray(p.artifactRefs) ? p.artifactRefs.map(String) : [],
      contextRefs: Array.isArray(p.contextRefs) ? p.contextRefs.map(String) : [],
      rawOutputRefs: Array.isArray(p.rawOutputRefs) ? p.rawOutputRefs.map(String) : [],
      childInvocationIds: Array.isArray(p.childInvocationIds) ? p.childInvocationIds.map(String) : [],
      omittedBytes: typeof p.omittedBytes === "number" ? p.omittedBytes : 0,
      costDelta: typeof p.costDelta === "number" ? p.costDelta : undefined,
      confidence: typeof p.confidence === "number" ? p.confidence : undefined,
      createdAt: input.timestamp ?? new Date().toISOString(),
      eventId,
      metadata: cloneJson(input.metadata)
    };
  }
}
