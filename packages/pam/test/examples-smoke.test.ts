import { describe, expect, test } from "bun:test";
import implementWithReview from "../examples/agents/implement-with-review";
import repoSummarizer from "../examples/agents/repo-summarizer";
import { summarizeAndReview, scoutInParallel, threadedRetry } from "../examples/flows/flow-algebra";
import {
  durableKernelProgramExample,
  pamLoopExample,
  ralphLikeLoopExample,
  recursiveRalphExample,
  rlmWorkspaceExample,
} from "../examples/flows/durable-behaviors";
import repoEditNoShell from "../examples/policies/repo-edit-no-shell";

function expectProgram(index: Awaited<ReturnType<typeof durableKernelProgramExample>>["index"], programRunId: string, status?: string) {
  const run = index.programRunsById.get(programRunId);
  expect(run).toBeDefined();
  if (status) expect(run?.status).toBe(status);
  expect(index.objectsByRef.has(`programRun:${programRunId}`)).toBe(true);
}

describe("PAM examples smoke", () => {
  test("existing userspace definitions remain import-compatible", () => {
    expect(repoSummarizer.id).toBe("repo-summarizer");
    expect(implementWithReview.id).toBe("implement-with-review");
    expect(repoEditNoShell.id).toBe("repo-edit-no-shell");
    expect(typeof summarizeAndReview).toBe("function");
    expect(typeof scoutInParallel).toBe("function");
    expect(typeof threadedRetry).toBe("function");
  });

  test("durable kernel and standard behavior examples rebuild indexes", async () => {
    const kernel = await durableKernelProgramExample();
    expectProgram(kernel.index, "example-kernel-program", "succeeded");
    expect(kernel.index.checkpointsByRun.get("example-kernel-program")?.map(cp => cp.checkpointId)).toContain("example-kernel-program:checkpoint:plan");

    const pamLoop = await pamLoopExample();
    expectProgram(pamLoop.index, "example-pam-loop", "succeeded");
    expect(pamLoop.index.nodeRunsByProgramRun.get("example-pam-loop")?.some(node => node.nodeType === "loop.iteration")).toBe(true);

    const loop = await ralphLikeLoopExample();
    expectProgram(loop.index, "example-ralph-loop", "succeeded");
    expect(loop.index.nodeRunsByProgramRun.get("example-ralph-loop")?.some(node => node.nodeType === "loop.iteration")).toBe(true);

    const recursive = await recursiveRalphExample();
    expectProgram(recursive.index, "example-parent-loop", "succeeded");
    expect(recursive.index.programRunsById.get("example-child-loop")?.parentProgramRunId).toBe("example-parent-loop");

    const rlm = await rlmWorkspaceExample();
    expectProgram(rlm.index, "example-rlm-program", "succeeded");
    expect(rlm.index.nodeRunsByProgramRun.get("example-rlm-program")?.some(node => node.nodeType === "std.rlm.step")).toBe(true);
    expect(rlm.index.contextHandlesByRun.get("example-rlm-program")?.length).toBeGreaterThan(0);
  });
});
