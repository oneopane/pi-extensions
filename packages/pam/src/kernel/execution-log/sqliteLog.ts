import type { Json } from "../../types";
import { SqliteMeshStoreBackend } from "../../core/storage/sqliteBackend";
import type { PamExecutionEventFilter, PamExecutionEventType, PamExecutionLogAppendOptions } from "../events";
import type { PamExecutionLog } from "./types";

export class SqlitePamExecutionLog implements PamExecutionLog {
  constructor(private readonly backend: SqliteMeshStoreBackend) {}

  append<TPayload extends Json = Json>(eventType: PamExecutionEventType, payload?: TPayload, options: PamExecutionLogAppendOptions<TPayload> = {}) {
    return this.backend.appendPamExecutionEvent(eventType, payload, options);
  }

  read(filter: PamExecutionEventFilter = {}) {
    return this.backend.readPamExecutionEvents(filter);
  }
}
