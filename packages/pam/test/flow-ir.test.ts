import { describe, expect, test } from "bun:test";
import { InMemoryPamExecutionLog, executeFlowProgramIR, policyCheckFlowProgramIR, typecheckFlowProgramIR, validateFlowProgramIR, type FlowProgramIR } from "../src/kernel";

describe("Flow IR validation and executor", () => {
  test("validator rejects unknown and malformed generated IR", () => {
    expect(validateFlowProgramIR({ programId: "bad", version: 1, root: { nodeId: "n1", kind: "evil" } as any })).toContain("root: unknown kind evil");
    expect(validateFlowProgramIR({ programId: "bad", version: 1, root: { nodeId: "seq", kind: "sequence", steps: {} } as any })).toContain("root.steps: must be an array of nodes");
    expect(validateFlowProgramIR({ programId: "bad", version: 1, root: { nodeId: "root", kind: "branch", then: { nodeId: "root", kind: "final" } } as any })).toContain("root.then: duplicate nodeId root");
    expect(validateFlowProgramIR({ programId: "bad", version: 1, root: { nodeId: "ctx", kind: "context", op: "mutate-session" } as any })).toContain("root: invalid context op mutate-session");
  });

  test("typecheck and policy-check reject unsafe generated IR before execution", async () => {
    const program: FlowProgramIR = { programId: "typed", version: 1, outputSchema: { type: "object", required: ["ok"], properties: { ok: { type: "boolean" } } }, root: { nodeId: "final", kind: "final", value: { ok: "no" } } };
    expect(typecheckFlowProgramIR(program)).toContain("root.final[0]: value does not match outputSchema");
    expect(policyCheckFlowProgramIR({ programId: "policy", version: 1, root: { nodeId: "call", kind: "call", target: "forbidden", mode: "fresh" } }, { allowedTargets: ["safe"], allowFreshSessions: false })).toEqual(expect.arrayContaining(["root: target forbidden is not allowed by policy", "root: fresh session mode is denied by policy"]));

    const log = new InMemoryPamExecutionLog();
    await expect(executeFlowProgramIR({ programId: "policy", version: 1, root: { nodeId: "call", kind: "call", target: "forbidden" } }, { log, programRunId: "pr-policy", policy: { deniedTargets: ["forbidden"] } })).rejects.toThrow("target forbidden is denied by policy");
  });

  test("executor covers branch, context, guard, map, reduce, and emits failure events", async () => {
    const program: FlowProgramIR = {
      programId: "ir-demo",
      version: 1,
      root: {
        nodeId: "seq",
        kind: "sequence",
        steps: [
          { nodeId: "branch", kind: "branch", then: { nodeId: "then", kind: "final", value: "then-value" }, else: { nodeId: "else", kind: "final", value: "else-value" } },
          { nodeId: "ctx", kind: "context", op: "peek", handle: "ctx-1" },
          { nodeId: "map", kind: "map", body: { nodeId: "map-body", kind: "final", value: "mapped" } },
          { nodeId: "reduce", kind: "reduce", inputs: ["a", "b"], reducer: { nodeId: "reducer", kind: "final", value: "reduced" } }
        ]
      }
    };
    const log = new InMemoryPamExecutionLog();
    const result = await executeFlowProgramIR(program, {
      log,
      programRunId: "pr-ir",
      resolveCondition: () => true,
      resolveMapItems: () => ["one", "two"],
      context: node => ({ op: node.op, handle: node.handle, value: "peeked" })
    });

    expect(result.status).toBe("succeeded");
    const events = await log.read({ programRunId: "pr-ir" });
    expect(events.map(event => event.eventType)).toContain("pam.program_run.completed");
    expect(events.map(event => event.eventType)).toContain("pam.branch.evaluated");
    expect(events.some(event => event.eventType === "pam.flow.node_completed" && (event.payload as any).nodeId === "then")).toBe(true);
    expect(events.some(event => event.eventType === "pam.flow.node_completed" && (event.payload as any).nodeId === "ctx" && (event.payload as any).output.value === "peeked")).toBe(true);
  });

  test("executor routes send nodes to executeSend instead of executeCall", async () => {
    const log = new InMemoryPamExecutionLog();
    const calls: string[] = [];
    const result = await executeFlowProgramIR({
      programId: "send-ir",
      version: 1,
      root: { nodeId: "send", kind: "send", target: "agent-ir", input: { subject: "hello" }, mode: "fresh" }
    }, {
      log,
      programRunId: "pr-send-ir",
      executeCall: () => { calls.push("call"); return { wrong: true }; },
      executeSend: node => { calls.push(node.kind); return { sent: true, target: node.target }; }
    });

    expect(result.status).toBe("succeeded");
    expect(calls).toEqual(["send"]);
    expect(result.output).toEqual({ sent: true, target: "agent-ir" });
    const events = await log.read({ programRunId: "pr-send-ir" });
    expect(events.some(event => event.eventType === "pam.flow.node_started" && (event.payload as any).nodeId === "send" && (event.payload as any).nodeType === "send")).toBe(true);
    expect(events.some(event => event.eventType === "pam.flow.node_completed" && (event.payload as any).nodeId === "send" && (event.payload as any).nodeType === "send")).toBe(true);
  });

  test("executor supports spawn nodes completing before await nodes synchronize", async () => {
    const log = new InMemoryPamExecutionLog();
    const calls: string[] = [];
    const result = await executeFlowProgramIR({
      programId: "spawn-await-ir",
      version: 1,
      root: { nodeId: "seq", kind: "sequence", steps: [
        { nodeId: "spawn", kind: "spawn", target: "agent-ir", input: { task: "go" }, handleRef: "h1" },
        { nodeId: "await", kind: "await", handleRef: "h1", timeoutMs: 1000 }
      ] }
    }, {
      log,
      programRunId: "pr-spawn-await-ir",
      executeSpawn: node => { calls.push(node.kind); return { backgroundId: "bg-1", invocationId: "inv-1", runId: "run-1", taskId: "task-1", handleRef: node.handleRef }; },
      executeAwait: node => { calls.push(node.kind); return { status: "succeeded", backgroundId: node.handleRef, output: { ok: true } }; }
    });

    expect(result.status).toBe("succeeded");
    expect(calls).toEqual(["spawn", "await"]);
    const events = await log.read({ programRunId: "pr-spawn-await-ir" });
    expect(events.some(event => event.eventType === "pam.flow.node_completed" && (event.payload as any).nodeId === "spawn")).toBe(true);
    expect(events.some(event => event.eventType === "pam.flow.node_completed" && (event.payload as any).nodeId === "await")).toBe(true);
  });

  test("executor routes durable checkpoint, context, observation, session, and budget primitives", async () => {
    const log = new InMemoryPamExecutionLog();
    const program: FlowProgramIR = {
      programId: "durable-ir",
      version: 1,
      root: {
        nodeId: "seq",
        kind: "sequence",
        steps: [
          { nodeId: "ctx-create", kind: "context", op: "create", handle: "ctx-ir", args: { kind: "artifact", sourceRef: "artifact:a" } },
          { nodeId: "ctx-peek", kind: "context", op: "peek", handle: "ctx-ir", args: { bytesRead: 7, resultRef: "context:peek" } },
          { nodeId: "obs", kind: "observe", sourceRef: "contextHandle:ctx-ir", summary: "peeked context" },
          { nodeId: "ckpt", kind: "checkpoint", checkpointId: "ckpt-ir", stateRef: "state:ir" },
          { nodeId: "call", kind: "call", target: "agent-ir", input: { task: "go" }, mode: "fresh" }
        ]
      }
    };

    const result = await executeFlowProgramIR(program, {
      log,
      programRunId: "pr-durable-ir",
      budget: { calls: 1, contextReads: 2, contextBytes: 10, observations: 1 },
      executeCall: node => ({ called: node.target })
    });

    expect(result.status).toBe("succeeded");
    const events = await log.read({ programRunId: "pr-durable-ir" });
    expect(events.map(event => event.eventType)).toContain("pam.checkpoint.created");
    expect(events.map(event => event.eventType)).toContain("pam.context_handle.created");
    expect(events.map(event => event.eventType)).toContain("pam.context_handle.peeked");
    expect(events.map(event => event.eventType)).toContain("pam.observation.created");
    expect(events.map(event => event.eventType)).toContain("pam.agent_session.selected");
    expect(events.filter(event => event.eventType === "pam.budget.consumed").length).toBeGreaterThanOrEqual(4);
  });

  test("executor enforces durable IR budgets", async () => {
    const log = new InMemoryPamExecutionLog();
    const result = await executeFlowProgramIR({ programId: "budget-ir", version: 1, root: { nodeId: "call", kind: "call", target: "agent-ir" } }, {
      log,
      programRunId: "pr-budget-ir",
      budget: { calls: 0.5 },
      executeCall: () => ({ unreachable: true })
    });

    expect(result.status).toBe("failed");
    const events = await log.read({ programRunId: "pr-budget-ir" });
    expect(events.some(event => event.eventType === "pam.budget.consumed" && (event.payload as any).metadata?.blocked === true)).toBe(true);
    expect(events.some(event => event.eventType === "pam.program_run.failed")).toBe(true);
  });

  test("executor emits loop iteration events", async () => {
    const log = new InMemoryPamExecutionLog();
    const result = await executeFlowProgramIR({ programId: "loop-ir", version: 1, root: { nodeId: "loop", kind: "loop", maxIterations: 2, body: { nodeId: "body", kind: "final", value: true } } }, {
      log,
      programRunId: "pr-loop-ir"
    });

    expect(result.status).toBe("succeeded");
    const events = await log.read({ programRunId: "pr-loop-ir" });
    expect(events.filter(event => event.eventType === "pam.loop.iteration_started")).toHaveLength(2);
    expect(events.filter(event => event.eventType === "pam.loop.iteration_completed")).toHaveLength(2);
  });

  test("executor charges loop budget exactly once per iteration", async () => {
    const log = new InMemoryPamExecutionLog();
    const result = await executeFlowProgramIR({ programId: "loop-budget-ir", version: 1, root: { nodeId: "loop", kind: "loop", maxIterations: 2, body: { nodeId: "body", kind: "final", value: true } } }, {
      log,
      programRunId: "pr-loop-budget-ir",
      budget: { loopIterations: 2 }
    });

    expect(result.status).toBe("succeeded");
    const consumed = (await log.read({ programRunId: "pr-loop-budget-ir", eventTypes: ["pam.budget.consumed"] })).map(event => event.payload as any);
    expect(consumed.filter(payload => payload.delta?.loopIterations === 1 && payload.primitive === "loop.iteration")).toHaveLength(2);
    expect(consumed.some(payload => payload.primitive === "loop" && payload.delta?.loopIterations)).toBe(false);
  });

  test("executor records node_failed when a primitive throws", async () => {
    const log = new InMemoryPamExecutionLog();
    const result = await executeFlowProgramIR({ programId: "guard-demo", version: 1, root: { nodeId: "guard", kind: "guard", body: { nodeId: "final", kind: "final", value: true } } }, {
      log,
      programRunId: "pr-guard",
      resolveGuard: () => false
    });

    expect(result.status).toBe("failed");
    const events = await log.read({ programRunId: "pr-guard" });
    expect(events.some(event => event.eventType === "pam.flow.node_failed" && (event.payload as any).nodeId === "guard")).toBe(true);
    expect(events.some(event => event.eventType === "pam.program_run.failed")).toBe(true);
  });
});
