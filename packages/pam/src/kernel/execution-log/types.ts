import type { Json } from "../../types";
import type { PamExecutionEntryRef, PamExecutionEvent, PamExecutionEventFilter, PamExecutionEventType, PamExecutionLogAppendOptions } from "../events";

export interface PamExecutionLog {
  append<TPayload extends Json = Json>(
    eventType: PamExecutionEventType,
    payload?: TPayload,
    options?: PamExecutionLogAppendOptions<TPayload>
  ): Promise<PamExecutionEntryRef>;
  read(filter?: PamExecutionEventFilter): Promise<PamExecutionEvent[]>;
}

export interface PamExecutionLogReplayResult {
  events: PamExecutionEvent[];
  eventCount: number;
  branchMode: "active" | "all";
}
