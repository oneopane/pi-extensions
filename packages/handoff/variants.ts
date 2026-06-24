export type HandoffVariantId = "general" | "rfc" | "implementation" | "research" | "debug" | "review" | "test";

export type HandoffVariant = {
  id: HandoffVariantId;
  command: `handoff:${HandoffVariantId}`;
  label: string;
  aliases: readonly string[];
  description: string;
  nextAgentRole: string;
  objectiveNoun: string;
  primaryOutcome: string;
  artifactInstructions: readonly string[];
  requiredSections: readonly string[];
  behaviorInstructions: readonly string[];
  finalResponseInstructions: readonly string[];
};

export const HANDOFF_VARIANTS: readonly HandoffVariant[] = [
  {
    id: "general",
    command: "handoff:general",
    label: "General / unflavored",
    aliases: ["default", "plain", "unflavored", "generic"],
    description: "Create a new-session prompt that preserves context without imposing a task-specific flavor.",
    nextAgentRole: "senior coding agent continuing from a concise, faithful session handoff",
    objectiveNoun: "handoff objective",
    primaryOutcome: "a faithful self-contained prompt that lets the next session continue with the user's stated goal",
    artifactInstructions: [
      "Do not require documentation artifacts by default.",
      "Do not impose implementation, RFC, review, research, debug, or testing structure unless the user's goal explicitly requires it.",
      "If the prior session established an artifact path, preserve it and explain how the next session should use it.",
    ],
    requiredSections: [
      "Role",
      "Objective",
      "Context From Prior Session",
      "Confirmed Facts And Decisions",
      "Important Files, Symbols, And Commands",
      "Work Already Completed",
      "Remaining Work Or Next Steps",
      "Assumptions",
      "Open Questions",
      "Required Behavior",
      "Validation Or Checks To Consider",
      "Constraints For The New Session",
    ],
    behaviorInstructions: [
      "Continue from the provided context without changing the task flavor unless the user asks.",
      "Verify supplied evidence against the codebase before relying on it.",
      "Read only the files needed to resume the task and fill gaps surgically.",
      "Preserve unrelated user changes.",
      "Avoid opportunistic refactors or broad exploration.",
    ],
    finalResponseInstructions: [
      "Summarize what was done in the new session.",
      "List files changed, if any.",
      "List validation commands run and results.",
      "Mention skipped validation, known risks, or follow-ups.",
    ],
  },
  {
    id: "rfc",
    command: "handoff:rfc",
    label: "RFC / technical design",
    aliases: ["design", "architecture", "architect", "plan"],
    description: "Create a new-session prompt for producing an implementation-ready RFC/design package.",
    nextAgentRole: "principal software architect and senior staff engineer",
    objectiveNoun: "RFC/design objective",
    primaryOutcome: "an implementation-ready technical design/RFC, written as documentation only",
    artifactInstructions: [
      "Propose a lowercase kebab-case documentation slug derived from the objective.",
      "Instruct the next session to write the design package under docs/plans/<proposed-slug>/ unless the user overrides the location.",
      "Use the default document layout: README.md, 01-context-and-existing-system.md, 02-proposed-architecture.md, 03-file-level-change-plan.md, 04-implementation-plan.md, and 05-testing-rollout-and-risks.md.",
      "For large or high-risk designs, suggest evidence.md, open-questions.md, or decision-log.md.",
      "The next session must not implement code or modify non-documentation files unless explicitly asked.",
    ],
    requiredSections: [
      "Role",
      "Objective",
      "Proposed Documentation Slug And Output Directory",
      "Documentation Output Instructions",
      "Context From Prior Session",
      "Confirmed Decisions",
      "Rejected Alternatives",
      "Required Files To Read First",
      "Optional / Reference Files",
      "Probably Irrelevant Areas",
      "Evidence Map",
      "Assumptions",
      "Open Questions",
      "Required Research Behavior",
      "Required RFC Output Format",
      "Constraints For The New Session",
    ],
    behaviorInstructions: [
      "Verify supplied evidence against the codebase before writing the RFC.",
      "Avoid restarting broad exploration unless the handoff is incomplete or contradicted by code.",
      "Distinguish confirmed facts, user decisions, inferred conclusions, assumptions, and open questions.",
      "Cite exact file paths and important symbols or interfaces when known.",
      "Make implementation tasks atomic, dependency-aware, independently reviewable, and independently testable.",
    ],
    finalResponseInstructions: [
      "Summarize the design package created or updated.",
      "List documentation files changed.",
      "List validation or inspection commands run.",
      "Mention skipped validation and known risks.",
    ],
  },
  {
    id: "implementation",
    command: "handoff:implementation",
    label: "Implementation",
    aliases: ["impl", "code", "coding"],
    description: "Create a new-session prompt for implementing a feature or change.",
    nextAgentRole: "senior staff implementation engineer",
    objectiveNoun: "implementation objective",
    primaryOutcome: "a minimal, correct, tested code change that implements the requested behavior",
    artifactInstructions: [
      "Do not require documentation artifacts by default.",
      "If the prior session already established a documentation or notes path, preserve it and explain how to use it.",
      "The next session should implement code only within the agreed scope and preserve unrelated changes.",
    ],
    requiredSections: [
      "Role",
      "Objective",
      "Proposed Task Slug",
      "Implementation Scope",
      "Context From Prior Session",
      "Confirmed Decisions",
      "Rejected Alternatives",
      "Required Files To Read First",
      "Optional / Reference Files",
      "Probably Irrelevant Areas",
      "Evidence Map",
      "Expected File-Level Change Plan",
      "Assumptions",
      "Open Questions",
      "Required Implementation Behavior",
      "Validation Plan",
      "Required Final Response Format",
      "Constraints For The New Session",
    ],
    behaviorInstructions: [
      "Inspect the current worktree before editing and preserve unrelated user changes.",
      "Read required files first, then fill gaps surgically.",
      "Implement the smallest coherent change that satisfies the objective.",
      "Follow existing code style and extension points.",
      "Update tests or docs when required by the objective or project norms.",
      "Avoid opportunistic refactors.",
      "Do not commit unless explicitly asked.",
    ],
    finalResponseInstructions: [
      "Summary of changes.",
      "Files changed.",
      "Validation commands run and results.",
      "Skipped validations, if any.",
      "Known risks or follow-ups.",
    ],
  },
  {
    id: "research",
    command: "handoff:research",
    label: "Focused research",
    aliases: ["investigate", "analysis", "explore", "spike"],
    description: "Create a new-session prompt for focused technical research.",
    nextAgentRole: "principal software investigator and senior staff engineer",
    objectiveNoun: "research objective",
    primaryOutcome: "evidence-backed answers to specific research questions and a recommendation or decision options",
    artifactInstructions: [
      "Do not require documentation artifacts by default.",
      "If the prior session already established a research artifact path, preserve it and explain what should be written there.",
      "The next session should avoid implementation unless explicitly asked.",
    ],
    requiredSections: [
      "Role",
      "Objective",
      "Proposed Research Slug",
      "Research Questions",
      "Scope And Non-Goals",
      "Context From Prior Session",
      "Confirmed Facts",
      "Current Hypotheses",
      "Rejected Explanations Or Directions",
      "Required Files To Read First",
      "Optional / Reference Files",
      "Probably Irrelevant Areas",
      "Evidence Map",
      "Prior Experiments Or Checks",
      "Assumptions",
      "Open Questions",
      "Required Research Behavior",
      "Required Research Output Format",
      "Constraints For The New Session",
    ],
    behaviorInstructions: [
      "Answer research questions with evidence, not speculation.",
      "Gather evidence before making recommendations.",
      "Prefer narrow code/documentation reads over broad repository sweeps.",
      "Mark hypotheses with confidence and what would confirm or falsify them.",
      "Avoid changing files unless explicitly asked.",
    ],
    finalResponseInstructions: [
      "Executive summary.",
      "Answer to each primary research question.",
      "Evidence table with exact paths/symbols/tool outputs.",
      "Confirmed facts and disconfirmed hypotheses.",
      "Remaining unknowns, recommendation, and next steps.",
    ],
  },
  {
    id: "debug",
    command: "handoff:debug",
    label: "Debug / root cause",
    aliases: ["bug", "fix", "failure", "root-cause", "rca"],
    description: "Create a new-session prompt for debugging or root-cause analysis.",
    nextAgentRole: "senior debugging engineer and root-cause investigator",
    objectiveNoun: "bug or failure",
    primaryOutcome: "a verified root cause and, when appropriate, a minimal fix with regression coverage",
    artifactInstructions: [
      "Do not require documentation artifacts by default.",
      "If an issue, debug-notes file, or tracking path was already established, preserve it.",
      "The next session may change code only after reproducing or validating the failure when feasible.",
    ],
    requiredSections: [
      "Role",
      "Objective",
      "Proposed Bug Slug",
      "Symptoms",
      "Reproduction Steps",
      "Environment",
      "Context From Prior Session",
      "Confirmed Facts",
      "Current Hypotheses",
      "Attempted Diagnostics Or Fixes",
      "Rejected Explanations",
      "Required Files To Read First",
      "Optional / Reference Files",
      "Probably Irrelevant Areas",
      "Evidence Map",
      "Assumptions",
      "Open Questions",
      "Required Debugging Behavior",
      "Validation And Regression Plan",
      "Required Final Response Format",
      "Constraints For The New Session",
    ],
    behaviorInstructions: [
      "Reproduce or verify the failure before changing code when feasible.",
      "Identify root cause before changing code.",
      "Make the smallest coherent fix that addresses root cause.",
      "Add or update regression tests where practical.",
      "Avoid broad refactors and symptom-masking workarounds.",
      "Preserve failed hypotheses and diagnostics with outcomes.",
    ],
    finalResponseInstructions: [
      "Root cause summary.",
      "Summary of fix, if one was made.",
      "Files changed, if any.",
      "Validation commands run and results.",
      "Regression coverage added or updated.",
      "Skipped validations, known risks, or follow-ups.",
    ],
  },
  {
    id: "review",
    command: "handoff:review",
    label: "Code / diff review",
    aliases: ["code-review", "diff", "pr", "audit"],
    description: "Create a new-session prompt for reviewing code or a diff.",
    nextAgentRole: "senior staff code reviewer",
    objectiveNoun: "review objective",
    primaryOutcome: "high-signal review feedback with precise, evidence-backed findings",
    artifactInstructions: [
      "Do not require documentation artifacts by default.",
      "If a Hunk session, commit range, PR, or review notes path was already established, preserve it.",
      "The next session should not modify files or add inline comments unless explicitly asked.",
    ],
    requiredSections: [
      "Role",
      "Objective",
      "Proposed Review Slug",
      "Review Scope",
      "Intended Behavior",
      "Context From Prior Session",
      "Confirmed Decisions And Accepted Tradeoffs",
      "Known Review Concerns",
      "Required Review Target",
      "Required Files To Read First",
      "Optional / Reference Files",
      "Probably Irrelevant Areas",
      "Evidence Map",
      "Tests And Validation Already Known",
      "Assumptions",
      "Open Questions",
      "Required Review Behavior",
      "Required Review Output Format",
      "Constraints For The New Session",
    ],
    behaviorInstructions: [
      "Inspect the diff or specified review target first.",
      "Focus on correctness, maintainability, safety, tests, and integration risks.",
      "Prioritize substantive issues over style nits.",
      "Separate blocking findings from non-blocking suggestions.",
      "Provide exact paths and lines or hunks when possible.",
      "Avoid implementing fixes unless explicitly asked.",
    ],
    finalResponseInstructions: [
      "Overall recommendation: approve, approve with comments, request changes, or blocked/needs info.",
      "Blocking findings ordered by severity.",
      "Non-blocking findings or suggestions.",
      "Test coverage assessment.",
      "Questions for the author.",
      "Files/hunks reviewed and areas not reviewed.",
    ],
  },
  {
    id: "test",
    command: "handoff:test",
    label: "Testing-focused work",
    aliases: ["tests", "testing", "qa", "coverage", "regression"],
    description: "Create a new-session prompt for testing-focused work.",
    nextAgentRole: "senior test engineer and implementation-minded staff engineer",
    objectiveNoun: "testing objective",
    primaryOutcome: "deterministic, maintainable test coverage for the requested behavior or risk",
    artifactInstructions: [
      "Do not require documentation artifacts by default.",
      "If a test plan or notes path was already established, preserve it.",
      "The next session may modify production code only when necessary for testability or to fix a discovered bug, and must explain why.",
    ],
    requiredSections: [
      "Role",
      "Objective",
      "Proposed Test Slug",
      "Behavior Or Risk To Cover",
      "Test Scope",
      "Context From Prior Session",
      "Confirmed Decisions",
      "Rejected Testing Approaches",
      "Required Guidance To Read First",
      "Required Files To Read First",
      "Optional / Reference Files",
      "Probably Irrelevant Areas",
      "Existing Test Inventory",
      "Evidence Map",
      "Assumptions",
      "Open Questions",
      "Required Testing Behavior",
      "Test Case Plan",
      "Validation Plan",
      "Required Final Response Format",
      "Constraints For The New Session",
    ],
    behaviorInstructions: [
      "Read testing guidance first when available, such as TESTING.md, package AGENTS.md, or package README/docs.",
      "Prefer narrow deterministic tests over broad or flaky tests.",
      "Avoid real network calls, real model calls, time dependence, and nondeterminism unless explicitly required.",
      "Use existing fixtures/helpers before creating new ones.",
      "Prefer package-local or targeted test commands while iterating.",
      "Explain any production-code change.",
    ],
    finalResponseInstructions: [
      "Summary of tests added or updated.",
      "Behavior/risk covered.",
      "Files changed.",
      "Validation commands run and results.",
      "Skipped validations, if any.",
      "Known risks, flakes, or follow-ups.",
    ],
  },
];

export const DEFAULT_HANDOFF_VARIANT_ID: HandoffVariantId = "general";

const VARIANT_BY_ID = new Map<HandoffVariantId, HandoffVariant>(HANDOFF_VARIANTS.map((variant) => [variant.id, variant]));
const VARIANT_BY_ALIAS = new Map<string, HandoffVariant>();

for (const variant of HANDOFF_VARIANTS) {
  VARIANT_BY_ALIAS.set(variant.id, variant);
  VARIANT_BY_ALIAS.set(variant.command, variant);
  for (const alias of variant.aliases) {
    VARIANT_BY_ALIAS.set(alias, variant);
  }
}

export function getHandoffVariant(idOrAlias: string): HandoffVariant | undefined {
  return VARIANT_BY_ALIAS.get(idOrAlias.trim().toLowerCase());
}

export function getRequiredHandoffVariant(id: HandoffVariantId): HandoffVariant {
  const variant = VARIANT_BY_ID.get(id);
  if (!variant) throw new Error(`Unknown handoff variant: ${id}`);
  return variant;
}

export function variantUsageSummary(): string {
  return HANDOFF_VARIANTS.map((variant) => `${variant.id} (${variant.aliases.slice(0, 3).join(", ")})`).join(", ");
}
