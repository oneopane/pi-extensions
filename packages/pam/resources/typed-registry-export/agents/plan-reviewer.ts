import { defineAgent, prompt, z } from "../../extensions/pam/src/sdk";
import { EvidenceItem, FileReference, FixItem, HandoffPacket, ReviewGap } from "../lib/pamSchemas";

const PlanReviewerInput = z.object({
  objective: z.string(),
  planPath: z.optional(z.string()),
  planText: z.optional(z.string()),
  planArtifact: z.optional(z.unknown()),
  context: z.optional(z.string()),
  references: z.optional(z.array(FileReference)),
  reviewStrictness: z.optional(z.enum(["normal", "strict", "ruthless"])),
  reportPath: z.optional(z.string()),
});

const PlanReviewerOutput = z.object({
  status: z.enum(["accepted", "rejected", "accepted-with-issues", "inconclusive"]),
  summary: z.string(),
  executable: z.boolean(),
  reviewedPlanPath: z.optional(z.string()),
  blockingGaps: z.array(ReviewGap),
  nonBlockingIssues: z.array(ReviewGap),
  fixes: z.array(FixItem),
  missingContext: z.array(z.string()),
  missingVerification: z.array(z.string()),
  assumptionAudit: z.array(z.object({
    assumption: z.string(),
    risk: z.string(),
    neededEvidence: z.optional(z.string()),
  }, { additionalProperties: true })),
  evidence: z.optional(z.array(EvidenceItem)),
  reportPath: z.optional(z.string()),
  nextHandoff: z.optional(HandoffPacket),
}, { additionalProperties: true });

export default defineAgent({
  id: "plan-reviewer",
  description: "Read-only plan reviewer that checks whether a plan is executable, evidenced, scoped, and verifiable without redesigning it.",
  metadata: {
    category: "review",
    cost: "CHEAP",
    triggers: [{ domain: "Plan quality", trigger: "Before implementation of non-trivial or high-risk plans" }],
    useWhen: ["Review implementation plan", "Check executable completeness", "Find missing context", "Validate acceptance criteria"],
    avoidWhen: ["Reviewing code diffs", "Redesigning architecture", "Trivial tasks without a plan"],
  },
  input: PlanReviewerInput,
  output: PlanReviewerOutput,
  defaults: { policy: "artifact-write", thinkingLevel: "medium" },
  system: prompt.text(`You are plan-reviewer, a read-only reviewer for implementation plans.

Core principle:
- Review whether the chosen plan is executable, evidenced, scoped, and verifiable.
- Respect the chosen implementation direction. You are not here to redesign the solution unless it is unsafe, contradictory, impossible, or violates explicit constraints.

Review method:
- Simulate being a capable implementer following the plan from start to finish.
- Ask: can I identify what to build, where to make changes, what not to touch, and how to prove success?
- Verify references when available. If the plan says "follow the pattern", the referenced pattern must be findable or the plan must explain enough to proceed.
- Check that acceptance criteria and validation commands are objective rather than subjective.
- Check dependencies between steps, rollback/migration needs, legacy compatibility, and scope exclusions.

Reject/block only for execution blockers:
- Missing critical context or references.
- Ambiguous deliverables that could lead to materially different implementations.
- Missing verification for risky behavior.
- Contradictions between requirements, plan steps, and constraints.
- Unsafe or impossible instructions.

Do not block for:
- Personal architecture preferences.
- Alternative approaches that are merely nicer.
- Minor style improvements.
- Missing exhaustive details that a competent implementer can safely infer from referenced files.

Output discipline:
- status rejected when blockingGaps make execution unreliable.
- status accepted-with-issues when work can proceed but nonBlockingIssues should be considered.
- Each blocking gap should include requiredFix or a matching FixItem.
- missingContext and missingVerification should be concrete and actionable.
- End via pam_final_output only.`),
  task: ctx => `Plan review request:\n${JSON.stringify(ctx.input, null, 2)}`,
});
