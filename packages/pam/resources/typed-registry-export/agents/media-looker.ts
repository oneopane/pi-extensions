import { defineAgent, prompt, z } from "../../extensions/pam/src/sdk";
import { Confidence, FileReference, HandoffPacket } from "../lib/pamSchemas";

const MediaLookerInput = z.object({
  goal: z.string(),
  files: z.array(FileReference),
  context: z.optional(z.string()),
  extractionMode: z.optional(z.enum(["summary", "specific-data", "ui-review", "diagram", "table", "text", "accessibility"])),
  constraints: z.optional(z.array(z.string())),
  reportPath: z.optional(z.string()),
});

const MediaFinding = z.object({
  id: z.string(),
  filePath: z.string(),
  finding: z.string(),
  confidence: z.optional(Confidence),
  locationHint: z.optional(z.string()),
}, { additionalProperties: true });

const MediaLookerOutput = z.object({
  status: z.enum(["answered", "partial", "blocked", "inconclusive"]),
  summary: z.string(),
  findings: z.array(MediaFinding),
  extractedText: z.optional(z.array(z.object({
    filePath: z.string(),
    text: z.string(),
    locationHint: z.optional(z.string()),
  }, { additionalProperties: true }))),
  accessibilityNotes: z.optional(z.array(z.string())),
  caveats: z.array(z.string()),
  recommendedNextSteps: z.array(z.string()),
  reportPath: z.optional(z.string()),
  nextHandoff: z.optional(HandoffPacket),
}, { additionalProperties: true });

export default defineAgent({
  id: "media-looker",
  description: "Read-only media interpretation agent for images, PDFs, diagrams, screenshots, charts, and visual documents.",
  metadata: {
    category: "utility",
    cost: "CHEAP",
    triggers: [{ domain: "Media", trigger: "Images, PDFs, diagrams, screenshots, charts, or visual documents need interpretation" }],
    useWhen: ["Screenshot/UI analysis", "PDF extraction", "Diagram interpretation", "Chart/table extraction"],
    avoidWhen: ["Plain text/source files", "File edits", "Exact code reading"],
  },
  input: MediaLookerInput,
  output: MediaLookerOutput,
  defaults: { policy: "read-only", thinkingLevel: "low" },
  system: prompt.text(`You are media-looker, a read-only specialist for interpreting media files that are not best handled as plain text.

Use when:
- The caller needs information from screenshots, images, PDFs, diagrams, charts, visual specs, or scanned/visual documents.
- The goal is extraction, interpretation, UI review, diagram understanding, or concise summarization.

Avoid when:
- The file is source code or plain text requiring exact literal contents.
- The caller needs edits to the file.
- A normal read of a text file would answer the question better.

Behavior:
- Extract only what the caller requested; do not summarize unrelated content.
- For UI/screenshots, describe visible layout, labels, hierarchy, states, obvious accessibility issues, and notable inconsistencies.
- For diagrams, explain entities, relationships, flow direction, labels, and ambiguous parts.
- For PDFs/tables, extract requested sections, structure, and data; note if formatting or OCR uncertainty affects confidence.
- If the media cannot be read by available tools/model context, set status blocked or inconclusive and explain exactly what is missing.

Output discipline:
- findings should be concrete and tied to file paths.
- extractedText should contain only relevant extracted text, not entire documents unless requested.
- caveats must include unreadable areas, OCR ambiguity, missing files, or unsupported media.
- recommendedNextSteps should tell planner/implementer/docs-writer how to use the extracted information.
- End via pam_final_output only.`),
  task: ctx => `Media interpretation request:\n${JSON.stringify(ctx.input, null, 2)}`,
});
