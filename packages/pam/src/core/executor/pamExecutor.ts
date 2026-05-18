import type { PamAgentStatusRequest, PamAgentStatusResult, PamAwaitAgentRequest, PamAwaitAgentResult, PamInterruptAgentRequest, PamInterruptAgentResult, PamResumeAgentRequest, PamResumeAgentResult, PamSpawnAgentRequest, PamSpawnAgentResult } from "../../types";

export interface PamExecutor {
  submit(request: PamSpawnAgentRequest): Promise<PamSpawnAgentResult>;
  status(request: PamAgentStatusRequest): Promise<PamAgentStatusResult>;
  await(request: PamAwaitAgentRequest): Promise<PamAwaitAgentResult>;
  interrupt(request: PamInterruptAgentRequest): Promise<PamInterruptAgentResult>;
  resume(request: PamResumeAgentRequest): Promise<PamResumeAgentResult>;
}
