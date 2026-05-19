import type { AgentRecord, EffectivePolicy, InvocationExecutionResult, MeshTask } from "../../types";
import type { MeshStore } from "../../store";
import { runModelExecutor } from "./modelExecutor";
import type { SdkDispatchProgressEvent } from "../../sdkDispatch";

export interface SdkSessionWorkerRequest {
  task: MeshTask;
  agent: AgentRecord;
  agentLookupId: string;
  mode?: "normal" | "dry-run" | "shadow";
  timeout?: number;
  timeoutMs?: number;
  resolvedPolicy: EffectivePolicy;
  onDispatchEvent?: (event: SdkDispatchProgressEvent) => void;
}

export interface SdkSessionWorkerResult {
  execution: InvocationExecutionResult;
  stdoutExcerpt?: string;
}

export class SdkSessionWorkerBackend {
  constructor(private readonly store: MeshStore) {}

  async execute(request: SdkSessionWorkerRequest): Promise<SdkSessionWorkerResult> {
    const typedAgent = (await this.store.load()).typedRegistry?.agents?.[request.agentLookupId];
    const structuredOutput = typedAgent ? { outputSchema: typedAgent.outputSchema, required: true, maxRepairAttempts: 1 } : undefined;
    const dispatch = await runModelExecutor(this.store, request.task, { ...request.agent, executionPolicy: request.resolvedPolicy.executionPolicy }, {
      dryRun: request.mode === "dry-run",
      timeoutMs: request.timeoutMs ?? request.timeout ?? request.resolvedPolicy.limits.timeoutMs ?? request.resolvedPolicy.executionPolicy.timeoutMs,
      effectivePolicy: request.resolvedPolicy,
      structuredOutput,
      onDispatchEvent: request.onDispatchEvent
    });
    return {
      stdoutExcerpt: dispatch.stdoutExcerpt,
      execution: {
        status: dispatch.exitCode === 0 ? "succeeded" : "failed",
        finalResponse: dispatch.finalResponse,
        usage: dispatch.usage,
        activities: dispatch.activities,
        structuredOutput: dispatch.structuredOutput,
        error: dispatch.exitCode === 0 ? undefined : dispatch.stderrExcerpt ?? dispatch.stderr
      }
    };
  }
}
