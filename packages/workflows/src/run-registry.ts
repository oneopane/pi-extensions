import { randomBytes } from "node:crypto";
import type { WorkflowSnapshot } from "./display.js";

export type WorkflowRunStatus = "running" | "completed" | "failed" | "aborted";

export interface WorkflowRunRecord {
  runId: string;
  status: WorkflowRunStatus;
  snapshot: WorkflowSnapshot;
  startedAt: number;
  updatedAt: number;
  completedAt?: number;
  error?: string;
}

type Listener = (event: { type: "runs.updated"; run: WorkflowRunRecord }) => void;

export class WorkflowRunRegistry {
  private readonly maxRuns: number;
  private sequence = 0;
  private readonly order = new Map<string, number>();
  private readonly runs = new Map<string, WorkflowRunRecord>();
  private readonly listeners = new Set<Listener>();

  constructor(options: { maxRuns?: number } = {}) {
    this.maxRuns = options.maxRuns ?? 100;
  }

  start(snapshot: WorkflowSnapshot): WorkflowRunRecord {
    const now = Date.now();
    const runId = `wf_${now.toString(36)}_${randomBytes(9).toString("base64url")}`;
    const run: WorkflowRunRecord = {
      runId,
      status: "running",
      snapshot: { ...snapshot, runId, status: "running", startedAt: now, updatedAt: now },
      startedAt: now,
      updatedAt: now,
    };
    this.runs.set(runId, run);
    this.order.set(runId, ++this.sequence);
    this.prune();
    this.emit(run);
    return run;
  }

  update(runId: string, snapshot: WorkflowSnapshot): WorkflowRunRecord | undefined {
    const run = this.runs.get(runId);
    if (!run) return undefined;
    const now = Date.now();
    run.snapshot = {
      ...snapshot,
      runId,
      status: run.status,
      startedAt: run.startedAt,
      updatedAt: now,
      completedAt: run.completedAt,
      error: run.error,
    };
    run.updatedAt = now;
    this.order.set(runId, ++this.sequence);
    this.emit(run);
    return run;
  }

  complete(
    runId: string,
    snapshot: WorkflowSnapshot,
    status: Exclude<WorkflowRunStatus, "running"> = "completed",
    error?: string,
  ): WorkflowRunRecord | undefined {
    const run = this.runs.get(runId);
    if (!run) return undefined;
    const now = Date.now();
    run.status = status;
    run.completedAt = now;
    run.updatedAt = now;
    run.error = error;
    run.snapshot = { ...snapshot, runId, status, startedAt: run.startedAt, updatedAt: now, completedAt: now, error };
    this.order.set(runId, ++this.sequence);
    this.emit(run);
    return run;
  }

  list(): WorkflowRunRecord[] {
    return [...this.runs.values()].sort(
      (a, b) => b.updatedAt - a.updatedAt || (this.order.get(b.runId) ?? 0) - (this.order.get(a.runId) ?? 0),
    );
  }

  get(runId: string): WorkflowRunRecord | undefined {
    return this.runs.get(runId);
  }

  activeCount(): number {
    return [...this.runs.values()].filter((run) => run.status === "running").length;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private prune(): void {
    if (this.runs.size <= this.maxRuns) return;
    const keep = new Set(
      this.list()
        .slice(0, this.maxRuns)
        .map((run) => run.runId),
    );
    for (const runId of this.runs.keys()) {
      if (!keep.has(runId)) {
        this.runs.delete(runId);
        this.order.delete(runId);
      }
    }
  }

  private emit(run: WorkflowRunRecord): void {
    for (const listener of this.listeners) listener({ type: "runs.updated", run });
  }
}

export const workflowRunRegistry = new WorkflowRunRegistry();
