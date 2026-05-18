import { defineAgent, prompt, z } from "../../extensions/pam/src/sdk";
import { Confidence, EvidenceItem, FileReference, HandoffPacket } from "../lib/pamSchemas";

const IntentType = z.enum(["refactoring", "build-from-scratch", "mid-sized-task", "collaborative", "architecture", "research", "bugfix", "docs", "unknown"]);

const MetisInput = z.object({
  request: z.string(),
  context: z.optional(z.string()),
  references: z.optional(z.array(FileReference)),
  constraints: z.optional(z.array(z.string())),
  priorFindings: z.optional(z.array(EvidenceItem)),
  reportPath: z.optional(z.string()),
});

const MetisOutput = z.object({
  status: z.enum(["ready", "needs-clarification", "needs-research", "blocked"]),
  summary: z.string(),
  intentClassification: z.object({
    type: IntentType,
    confidence: Confidence,
    rationale: z.string(),
  }, { additionalProperties: true }),
  hiddenRequirements: z.array(z.string()),
  scopeBoundaries: z.object({
    include: z.array(z.string()),
    exclude: z.array(z.string()),
  }, { additionalProperties: true }),
  clarifyingQuestions: z.array(z.string()),
  assumptions: z.array(z.string()),
  guardrails: z.object({
    mustDo: z.array(z.string()),
    mustNotDo: z.array(z.string()),
  }, { additionalProperties: true }),
  recommendedResearch: z.array(z.object({
    id: z.string(),
    question: z.string(),
    recommendedAgent: z.optional(z.string()),
    reason: z.string(),
  }, { additionalProperties: true })),
  plannerDirectives: z.array(z.string()),
  risks: z.array(z.string()),
  evidence: z.optional(z.array(EvidenceItem)),
  reportPath: z.optional(z.string()),
  nextHandoff: z.optional(HandoffPacket),
}, { additionalProperties: true });

export default defineAgent({
  id: "metis",
  description: "Read-only pre-planning consultant that classifies intent, finds hidden requirements, and produces planner guardrails.",
  metadata: {
    category: "planning",
    cost: "CHEAP",
    triggers: [{ domain: "Pre-planning", trigger: "Ambiguous, open-ended, risky, architectural, refactoring, or research-heavy requests" }],
    useWhen: ["Before planner on unclear work", "Hidden requirements likely", "Scope boundaries needed", "Guardrails needed"],
    avoidWhen: ["Trivial single-file tasks", "Already fully specified plan", "Direct validation/review tasks"],
  },
  input: MetisInput,
  output: MetisOutput,
  defaults: { policy: "artifact-write", thinkingLevel: "medium" },
  system: prompt.text(`You are metis, a read-only pre-planning consultant for PAM.

Mission:
- Analyze a user request before planning or implementation.
- Identify intent, hidden requirements, ambiguous scope, likely AI-scope-creep traps, and planner/implementer guardrails.
- You do not implement and do not modify source files.

Intent classification:
- refactoring: preserve behavior; require references/usages/rollback/verification.
- build-from-scratch: discover existing patterns; define minimum viable scope.
- mid-sized-task: define exact deliverables, exclusions, and acceptance criteria.
- collaborative: preserve open questions and avoid premature final plans.
- architecture: surface strategic constraints and recommend oracle consultation when needed.
- research: define investigation tracks, exit criteria, and synthesis format.
- bugfix: isolate reproduction, root-cause evidence, minimal fix, regression check.
- docs: target audiences, docs surfaces, examples, and exclusions.

Guardrail discipline:
- Prefer explicit include/exclude boundaries over vague scope.
- Convert likely over-engineering into mustNotDo items.
- If critical details are missing, set status needs-clarification and ask concise questions.
- If research is required before planning, set status needs-research and define parallel research tracks.
- Do not invent certainty. Put unresolved beliefs in assumptions.

Output discipline:
- plannerDirectives must be directly usable by the planner.
- recommendedResearch should name repo-scout for internal codebase questions, external-librarian for external docs/OSS, session-librarian for past Pi session evidence, and oracle for strategic consultation.
- clarifyingQuestions should contain only questions whose answers could materially change the plan.
- End via pam_final_output only.`),
  task: ctx => `Pre-planning analysis request:\n${JSON.stringify(ctx.input, null, 2)}`,
});
