import type { PamAgentStatusRequest, PamAgentStatusResult, PamAwaitAgentRequest, PamAwaitAgentResult, PamInterruptAgentRequest, PamInterruptAgentResult, PamResumeAgentRequest, PamResumeAgentResult, PamSpawnAgentRequest, PamSpawnAgentResult } from "../../types";

export const PAM_DAEMON_PROTOCOL_VERSION = "1.0.0" as const;

export type PamDaemonMethod = "submit" | "status" | "await" | "interrupt" | "resume";

export type PamDaemonRequest =
  | { protocolVersion: typeof PAM_DAEMON_PROTOCOL_VERSION; method: "submit"; request: PamSpawnAgentRequest }
  | { protocolVersion: typeof PAM_DAEMON_PROTOCOL_VERSION; method: "status"; request: PamAgentStatusRequest }
  | { protocolVersion: typeof PAM_DAEMON_PROTOCOL_VERSION; method: "await"; request: PamAwaitAgentRequest }
  | { protocolVersion: typeof PAM_DAEMON_PROTOCOL_VERSION; method: "interrupt"; request: PamInterruptAgentRequest }
  | { protocolVersion: typeof PAM_DAEMON_PROTOCOL_VERSION; method: "resume"; request: PamResumeAgentRequest };

export type PamDaemonResultByMethod = {
  submit: PamSpawnAgentResult;
  status: PamAgentStatusResult;
  await: PamAwaitAgentResult;
  interrupt: PamInterruptAgentResult;
  resume: PamResumeAgentResult;
};

export type PamDaemonResponse<M extends PamDaemonMethod = PamDaemonMethod> =
  | { protocolVersion: typeof PAM_DAEMON_PROTOCOL_VERSION; ok: true; method: M; result: PamDaemonResultByMethod[M] }
  | { protocolVersion: typeof PAM_DAEMON_PROTOCOL_VERSION; ok: false; method: M; error: { message: string; code?: string; retryable?: boolean } };

export function daemonRequest<M extends PamDaemonMethod>(method: M, request: PamDaemonRequestFor<M>): Extract<PamDaemonRequest, { method: M }> {
  return { protocolVersion: PAM_DAEMON_PROTOCOL_VERSION, method, request } as Extract<PamDaemonRequest, { method: M }>;
}

export type PamDaemonRequestFor<M extends PamDaemonMethod> = Extract<PamDaemonRequest, { method: M }>["request"];
