import { defineAgent } from "../../extensions/pam/src/sdk";
import { ValidatorInput, ValidatorOutput } from "../lib/pamSchemas";
import { legacySystem, renderInput } from "../lib/pamAgentShared";

export default defineAgent({
  id: "validator",
  description: "Rigorous read-only implementation-plan verification against explicit working-copy or committed scope.",
  metadata: { category: "validation", cost: "EXPENSIVE", triggers: [{ domain: "Validation", trigger: "Verify implementation against plan and evidence before declaring complete" }], useWhen: ["Final implementation validation", "Evidence-backed completion check", "Working-copy/commit scope verification"], avoidWhen: ["Initial exploration", "Making edits", "Unscoped review"] },
  input: ValidatorInput,
  output: ValidatorOutput,
  defaults: { policy: "artifact-write", model: "openai-codex/gpt-5.5", thinkingLevel: "low" },
  system: legacySystem("validator.md", "\n- Return requirements, results, gaps, and fixes as typed arrays. The status field must be one of pass, pass-with-issues, fail, inconclusive.\n- Validate every completion claim against concrete evidence: file references, diffs, command/test output, artifacts, or explicit negative findings. No evidence means unverified/inconclusive, not pass.\n- Map each requirement to a ValidationResult and attach evidenceIds or gapIds whenever possible.\n- Distinguish implemented, partial, missing, unverified, and divergent. Do not collapse uncertainty into success.\n- Respect the stated plan scope and exclusions; report out-of-scope observations separately unless they block validation."),
  task: ctx => renderInput(ctx.input),
});
