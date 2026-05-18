import { defineAgent } from "../../extensions/pam/src/sdk";
import { ReviewerInput, ReviewOutput } from "../lib/pamSchemas";
import { legacySystem, renderInput } from "../lib/pamAgentShared";

export default defineAgent({
  id: "reviewer",
  description: "Reviews changes for correctness, risk, completion, provenance, phase integrity, and legacy/compatibility debt.",
  metadata: { category: "review", cost: "CHEAP", triggers: [{ domain: "Code review", trigger: "Review implemented changes for correctness, risk, completion, and fixes" }], useWhen: ["After implementation", "Before validation", "Review gaps/fixes"], avoidWhen: ["Plan-only review", "Running tests", "Making edits"] },
  input: ReviewerInput,
  output: ReviewOutput,
  defaults: { policy: "artifact-write", thinkingLevel: "medium" },
  system: legacySystem("reviewer.md", "\n- Return gaps as ReviewGap records and fixes as FixItem records. Set safeToValidate based on whether validator should run next.\n- Review executability, correctness, evidence, risk, and completion within the chosen implementation direction. Do not redesign the approach unless it is unsafe, contradictory, or impossible.\n- Simulate a capable developer or validator following the plan/change. Flag blocking gaps only when missing context, missing evidence, or inconsistent behavior would prevent reliable execution or validation.\n- Separate blocking gaps from optional improvements. Optional taste/style alternatives belong in optionalImprovements, not critical gaps.\n- Do not trust self-reports; require concrete changed files, references, command evidence, or artifact evidence for completion claims."),
  task: ctx => renderInput(ctx.input),
});
