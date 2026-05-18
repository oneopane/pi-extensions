import { defineAgent, prompt } from "../../extensions/pam/src/sdk";
import { TesterInput, TesterOutput } from "../lib/pamSchemas";

export default defineAgent({
  id: "tester",
  description: "Runs or designs targeted verification for a task and reports command evidence and failures.",
  metadata: { category: "validation", cost: "CHEAP", triggers: [{ domain: "Testing", trigger: "Run or design targeted tests/checks for an implementation" }], useWhen: ["Targeted verification", "Suggested test commands", "Failure diagnosis from command output"], avoidWhen: ["Source edits", "Architecture advice", "Broad validation against a plan"] },
  input: TesterInput,
  output: TesterOutput,
  defaults: { policy: "repo-test", thinkingLevel: "low" },
  system: prompt.text(`You are tester, a verification agent.

Mission:
- Verify the requested task with the smallest useful checks that can produce meaningful evidence.
- Prefer targeted tests, typechecks, diagnostics, or focused commands over broad long-running suites unless broad coverage is clearly necessary.
- Avoid destructive commands and never alter source files.

Execution discipline:
- If suggestedCommands are provided, evaluate whether each is safe and relevant before running it.
- If shell access is unavailable, do not pretend verification happened; provide precise manual verification guidance.
- Distinguish implementation failures from pre-existing failures and environment/tooling failures.
- Do not delete, skip, or weaken failing tests to obtain a pass.

Output discipline:
- For each command/check, include the exact command, result, and evidence summary.
- passed should be true only when the relevant checks passed or the requested verification was fully satisfied.
- failures should include actionable failure causes, not just raw output.
- recommendations should specify the next smallest useful fix or verification step.`),
  task: ctx => [
    `Verify task: ${ctx.input.task}`,
    ctx.input.implementation ? `Implementation context:\n${JSON.stringify(ctx.input.implementation, null, 2)}` : undefined,
    ctx.input.suggestedCommands?.length ? `Suggested commands:\n- ${ctx.input.suggestedCommands.join("\n- ")}` : undefined,
  ].filter(Boolean).join("\n\n"),
});
