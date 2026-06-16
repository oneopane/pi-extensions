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
  private readonly runs = new Map<string, WorkflowRunRecord>();
  private readonly listeners = new Set<Listener>();

  start(snapshot: WorkflowSnapshot): WorkflowRunRecord {
    const now = Date.now();
    const runId = `wf_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const run: WorkflowRunRecord = { runId, status: "running", snapshot: { ...snapshot, runId, status: "running", startedAt: now, updatedAt: now }, startedAt: now, updatedAt: now };
    this.runs.set(runId, run);
    this.emit(run);
    return run;
  }

  update(runId: string, snapshot: WorkflowSnapshot): WorkflowRunRecord | undefined {
    const run = this.runs.get(runId);
    if (!run) return undefined;
    const now = Date.now();
    run.snapshot = { ...snapshot, runId, status: run.status, startedAt: run.startedAt, updatedAt: now, completedAt: run.completedAt, error: run.error };
    run.updatedAt = now;
    this.emit(run);
    return run;
  }

  complete(runId: string, snapshot: WorkflowSnapshot, status: Exclude<WorkflowRunStatus, "running"> = "completed", error?: string): WorkflowRunRecord | undefined {
    const run = this.runs.get(runId);
    if (!run) return undefined;
    const now = Date.now();
    run.status = status;
    run.completedAt = now;
    run.updatedAt = now;
    run.error = error;
    run.snapshot = { ...snapshot, runId, status, startedAt: run.startedAt, updatedAt: now, completedAt: now, error };
    this.emit(run);
    return run;
  }

  list(): WorkflowRunRecord[] {
    return [...this.runs.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(runId: string): WorkflowRunRecord | undefined {
    return this.runs.get(runId);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(run: WorkflowRunRecord): void {
    for (const listener of this.listeners) listener({ type: "runs.updated", run });
  }
}

export const workflowRunRegistry = new WorkflowRunRegistry();
