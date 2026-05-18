import type { AgentRecord, InvocationExecutionResult, MeshTask } from "../../types";
import type { MeshStore } from "../../store";

export interface InvocationExecutorRequest {
  store: MeshStore;
  task: MeshTask;
  agent: AgentRecord;
  timeoutMs?: number;
  retryCount?: number;
  dryRun?: boolean;
  executionPolicy?: AgentRecord["executionPolicy"];
  structuredOutput?: import("../../types").StructuredOutputConfig;
}

export interface InvocationExecutor {
  execute(request: InvocationExecutorRequest): Promise<InvocationExecutionResult>;
}
