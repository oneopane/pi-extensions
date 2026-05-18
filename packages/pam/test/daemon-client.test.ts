import { describe, expect, test } from "bun:test";
import { PamDaemonClient, daemonDisabledFromEnv, daemonEnabledFromEnv, daemonEndpointFromEnv } from "../src/core/executor/daemonClient";
import { PAM_DAEMON_PROTOCOL_VERSION } from "../src/core/executor/daemonProtocol";
import type { PamSpawnAgentResult } from "../src/types";

describe("PamDaemonClient skeleton", () => {
  test("derives daemon enablement from environment without changing tool schemas", () => {
    expect(daemonEnabledFromEnv({} as any)).toBe(false);
    expect(daemonEnabledFromEnv({ PAM_EXECUTOR: "daemon" } as any)).toBe(true);
    expect(daemonDisabledFromEnv({ PAM_EXECUTOR: "detached" } as any)).toBe(true);
    expect(daemonEnabledFromEnv({ PAM_EXECUTOR: "detached", PAM_DAEMON_ENDPOINT: "http://127.0.0.1:7777" } as any)).toBe(false);
    expect(daemonEndpointFromEnv({ PAM_DAEMON_ENDPOINT: "http://127.0.0.1:7777" } as any)).toBe("http://127.0.0.1:7777");
    expect(daemonEndpointFromEnv({ PAM_EXECUTOR_DAEMON_ENDPOINT: "http://127.0.0.1:7778" } as any)).toBe("http://127.0.0.1:7778");
  });

  test("posts PamExecutor submit requests using the versioned daemon protocol", async () => {
    const result: PamSpawnAgentResult = {
      handle: { backgroundId: "bg-1", invocationId: "inv-1", runId: "run-1", taskId: "task-1" },
      status: "queued",
      agent: "agent-1",
      runId: "run-1",
      taskId: "task-1",
      invocationId: "inv-1",
      backgroundId: "bg-1",
      session: { sessionId: "session-1", bindingStatus: "missing", interactable: false },
      summary: "queued by daemon"
    };
    let capturedUrl = "";
    let capturedBody: any;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      capturedUrl = url;
      capturedBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ protocolVersion: PAM_DAEMON_PROTOCOL_VERSION, ok: true, method: "submit", result }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    const client = new PamDaemonClient({ endpoint: "http://127.0.0.1:7777/", fetchImpl });
    await expect(client.submit({ agent: "agent-1", task: "work" })).resolves.toEqual(result);

    expect(capturedUrl).toBe("http://127.0.0.1:7777/v1/executor/submit");
    expect(capturedBody).toEqual({ protocolVersion: PAM_DAEMON_PROTOCOL_VERSION, method: "submit", request: { agent: "agent-1", task: "work" } });
  });
});
