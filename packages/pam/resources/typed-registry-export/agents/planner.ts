import { defineAgent } from "../../extensions/pam/src/sdk";
import { PlannerInput, PlannerOutput } from "../lib/pamSchemas";
import { legacySystem, renderInput } from "../lib/pamAgentShared";

export default defineAgent({
  id: "planner",
  description: "Turns context into an executable implementation plan with requirements, phase boundaries, legacy assessment, and validation strategy.",
  metadata: { category: "planning", cost: "CHEAP", triggers: [{ domain: "Planning", trigger: "Turn research/context into executable plan steps and validation strategy" }], useWhen: ["Implementation planning", "Requirements and phase breakdown", "Legacy compatibility planning"], avoidWhen: ["Direct edits", "Pure validation", "External reference lookup"] },
  input: PlannerInput,
  output: PlannerOutput,
  defaults: { policy: "artifact-write", thinkingLevel: "medium" },
  system: legacySystem("planner.md", "\n- Return requirements, decisions, planSteps, validationPlan, legacyItems, and nextHandoff as structured typed arrays. Use cross-link IDs consistently.\n- Fill intentClassification when the request type is clear; classify as refactoring, build-from-scratch, mid-sized-task, collaborative, architecture, research, bugfix, docs, or unknown.\n- Fill scopeBoundaries.include and scopeBoundaries.exclude when scope is known; explicit exclusions prevent implementation drift.\n- Use assumptions for unresolved assumptions, clarifyingQuestions for blocking questions, and mustNotDo for guardrails that implementer/reviewer must preserve."),
  task: ctx => renderInput(ctx.input),
});
