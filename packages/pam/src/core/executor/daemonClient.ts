import type { PamAgentStatusRequest, PamAgentStatusResult, PamAwaitAgentRequest, PamAwaitAgentResult, PamInterruptAgentRequest, PamInterruptAgentResult, PamResumeAgentRequest, PamResumeAgentResult, PamSpawnAgentRequest, PamSpawnAgentResult } from "../../types";
import type { PamExecutor } from "./pamExecutor";
import { daemonRequest, type PamDaemonMethod, type PamDaemonRequestFor, type PamDaemonResponse, type PamDaemonResultByMethod } from "./daemonProtocol";

export interface PamDaemonClientOptions {
  endpoint: string;
  fetchImpl?: typeof fetch;
}

function normalizeEndpoint(endpoint: string): string {
  return endpoint.endsWith("/") ? endpoint.slice(0, -1) : endpoint;
}

export class PamDaemonUnavailableError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
    this.name = "PamDaemonUnavailableError";
  }
}

export class PamDaemonClient implements PamExecutor {
  private readonly endpoint: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: PamDaemonClientOptions) {
    this.endpoint = normalizeEndpoint(options.endpoint);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  submit(request: PamSpawnAgentRequest): Promise<PamSpawnAgentResult> { return this.call("submit", request); }
  status(request: PamAgentStatusRequest): Promise<PamAgentStatusResult> { return this.call("status", request); }
  await(request: PamAwaitAgentRequest): Promise<PamAwaitAgentResult> { return this.call("await", request); }
  interrupt(request: PamInterruptAgentRequest): Promise<PamInterruptAgentResult> { return this.call("interrupt", request); }
  resume(request: PamResumeAgentRequest): Promise<PamResumeAgentResult> { return this.call("resume", request); }

  private async call<M extends PamDaemonMethod>(method: M, request: PamDaemonRequestFor<M>): Promise<PamDaemonResultByMethod[M]> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.endpoint}/v1/executor/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(daemonRequest(method, request))
      });
    } catch (error) {
      throw new PamDaemonUnavailableError(`PAM daemon is unavailable at ${this.endpoint}`, error);
    }

    let payload: PamDaemonResponse<M>;
    try {
      payload = await response.json() as PamDaemonResponse<M>;
    } catch (error) {
      throw new Error(`PAM daemon returned non-JSON response for ${method}: ${response.status}`, { cause: error });
    }

    if (!response.ok || !payload.ok) {
      const message = payload && "error" in payload ? payload.error.message : `HTTP ${response.status}`;
      throw new Error(`PAM daemon ${method} failed: ${message}`);
    }
    return payload.result;
  }
}

export function daemonEndpointFromEnv(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.PAM_DAEMON_ENDPOINT || env.PAM_EXECUTOR_DAEMON_ENDPOINT;
}

export function daemonDisabledFromEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PAM_EXECUTOR === "detached" || env.PAM_EXECUTOR === "local" || env.PAM_EXECUTOR === "off";
}

export function daemonEnabledFromEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return !daemonDisabledFromEnv(env) && (env.PAM_EXECUTOR === "daemon" || Boolean(daemonEndpointFromEnv(env)));
}
