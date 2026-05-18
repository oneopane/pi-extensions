import { createFlow } from "../../src/sdk";

const flow = createFlow();

export async function summarizeAndReview(task: string) {
  return flow.chain()
    .step("summary", () => flow.call("repo-summarizer", { task }))
    .step("review", s => flow.call("reviewer", { task, summary: s.summary.output }))
    .run();
}

export async function scoutInParallel(task: string) {
  return flow.parallel({
    api: flow.call("api-scout", { task }),
    db: flow.call("db-scout", { task }),
    ui: flow.call("ui-scout", { task }),
  }, { mode: "settled", maxConcurrency: 3 });
}

export async function threadedRetry(task: string) {
  const thread = flow.thread("review-loop");
  const impl = await thread.call("implementer", { task });
  return flow.forkFrom(impl).call("implementer", { task, previous: impl.output }).run();
}
