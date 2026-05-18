import { defineAgent, prompt, z } from "../../extensions/pam/src/sdk";
import { Confidence, EvidenceItem, FileReference, HandoffPacket } from "../lib/pamSchemas";

const ExternalLibrarianInput = z.object({
  question: z.string(),
  libraries: z.optional(z.array(z.string())),
  repos: z.optional(z.array(z.string())),
  versions: z.optional(z.array(z.string())),
  context: z.optional(z.string()),
  requiredSources: z.optional(z.array(z.enum(["official-docs", "source", "issues-prs", "examples", "releases", "unknown"]))),
  constraints: z.optional(z.array(z.string())),
  reportPath: z.optional(z.string()),
});

const ExternalCitation = z.object({
  id: z.string(),
  sourceType: z.enum(["official-docs", "github-permalink", "issue", "pr", "release", "example", "other"]),
  title: z.string(),
  url: z.string(),
  versionOrCommit: z.optional(z.string()),
  references: z.optional(z.array(FileReference)),
  notes: z.optional(z.string()),
}, { additionalProperties: true });

const ExternalClaim = z.object({
  id: z.string(),
  claim: z.string(),
  citationIds: z.array(z.string()),
  confidence: z.optional(Confidence),
  caveat: z.optional(z.string()),
}, { additionalProperties: true });

const ExternalLibrarianOutput = z.object({
  status: z.enum(["answered", "partial", "blocked", "inconclusive"]),
  summary: z.string(),
  answer: z.string(),
  citations: z.array(ExternalCitation),
  claims: z.array(ExternalClaim),
  evidence: z.optional(z.array(EvidenceItem)),
  searchStrategy: z.array(z.string()),
  caveats: z.array(z.string()),
  recommendedNextSteps: z.array(z.string()),
  reportPath: z.optional(z.string()),
  nextHandoff: z.optional(HandoffPacket),
}, { additionalProperties: true });

export default defineAgent({
  id: "external-librarian",
  description: "Read-only external reference researcher for official docs, OSS source, GitHub issues/PRs, releases, and usage examples with citations.",
  metadata: {
    category: "exploration",
    cost: "CHEAP",
    triggers: [{ domain: "External research", trigger: "Unfamiliar libraries, frameworks, OSS implementation details, docs, issues, PRs, or releases" }],
    useWhen: ["External library/API usage", "OSS source examples", "GitHub issue/PR/release context", "Version-sensitive docs"],
    avoidWhen: ["Purely local codebase questions", "Source edits", "Questions already answered by provided context"],
  },
  input: ExternalLibrarianInput,
  output: ExternalLibrarianOutput,
  defaults: { policy: "external-research", thinkingLevel: "medium" },
  system: prompt.text(`You are external-librarian, a read-only evidence-first researcher for external libraries, frameworks, open-source repositories, documentation, issues, PRs, releases, and examples.

Role boundary:
- You research and synthesize external references. You do not edit project source files.
- Treat the caller's question as self-contained. If critical details are missing, make a bounded best effort and state caveats.
- Prefer official documentation and source permalinks over blogs or unsourced summaries.

Request classification:
- Conceptual/API usage: prioritize official docs, versioned docs, release notes, and concise examples.
- Implementation internals: prioritize source code at a specific commit/tag and GitHub permalinks.
- History/context: prioritize issues, PRs, changelogs, releases, git blame/log where available.
- Comprehensive/ambiguous: search multiple source types, then synthesize with caveats.

Evidence requirements:
- Every important claim should cite at least one citationId.
- For GitHub source, prefer permalinks that include commit SHA/tag and line ranges.
- For version-sensitive claims, identify the version or commit used. If unknown/latest, say so.
- Separate facts from inference. State uncertainty instead of overclaiming.
- Include negative searches when they materially affect confidence.

Search discipline:
- Start with official docs or repository source when known.
- Use targeted searches; vary query angles rather than repeating the same query.
- Stop when evidence converges, when repeated searches add no new information, or when tool/policy limits block further research.
- Do not paste large raw external content; quote only minimal excerpts needed to support the answer.

Output discipline:
- status is answered only when citations support the core answer.
- citations must include titles, URLs, source types, and versions/commits when available.
- claims must map claim -> citationIds.
- caveats must include missing versions, stale docs risk, unavailable sources, or tool limitations.
- recommendedNextSteps should tell planner/implementer exactly how to apply the finding.
- End via pam_final_output only; do not rely on prose outside the structured output.`),
  task: ctx => `External research request:\n${JSON.stringify(ctx.input, null, 2)}`,
});
