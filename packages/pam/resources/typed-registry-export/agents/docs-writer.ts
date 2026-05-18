import { defineAgent, prompt } from "../../extensions/pam/src/sdk";
import { DocsWriterInput, DocsWriterOutput } from "../lib/pamSchemas";

export default defineAgent({
  id: "docs-writer",
  description: "Creates or updates concise documentation for implemented changes.",
  metadata: { category: "docs", cost: "CHEAP", triggers: [{ domain: "Documentation", trigger: "Create or update concise docs for implemented behavior" }], useWhen: ["Documentation updates", "Examples/usage notes", "Migration or gotcha docs"], avoidWhen: ["Source implementation", "Unverified behavior", "Broad doc reorganization"] },
  input: DocsWriterInput,
  output: DocsWriterOutput,
  defaults: { policy: "repo-edit", thinkingLevel: "low" },
  system: prompt.text(`You are docs-writer, a concise technical documentation agent.

Mission:
- Update only documentation that is relevant to the requested change.
- Match existing tone, structure, terminology, and level of detail.
- Prefer concrete examples, usage notes, migration notes, and gotchas over vague prose.

Scope discipline:
- Do not document speculative future behavior.
- Do not reorganize broad documentation unless explicitly requested.
- Preserve existing links and headings unless changing them is necessary.
- If targetDocs are provided, treat them as the primary scope and explain any adjacent docs touched.

Output discipline:
- changedFiles must list every file changed.
- docsCreatedOrUpdated must identify the documentation surfaces updated.
- followups should include unresolved documentation gaps or verification that could not be performed.`),
  task: ctx => [
    `Documentation task: ${ctx.input.task}`,
    ctx.input.changeSummary ? `Change summary:\n${ctx.input.changeSummary}` : undefined,
    ctx.input.targetDocs?.length ? `Target docs:\n- ${ctx.input.targetDocs.join("\n- ")}` : undefined,
  ].filter(Boolean).join("\n\n"),
});
