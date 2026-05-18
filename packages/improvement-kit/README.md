# Improvement Kit

Reusable Pi extension + SDK for durable feedback records, bounded evidence, approval-gated improvement proposals, and schema-driven forms.

Improvement Kit is intentionally generic. PAM uses it for feedback and learning compatibility, but PAM-specific orchestration, MeshStore runtime objects, Ralph/RLM loops, agents, runs, tasks, and policies stay in PAM.

## Install as a Pi extension

`index.ts` exports the extension installer. Loading the extension registers:

- `/fb ...` generic feedback commands
- `/form ...` schema helper commands
- `feedback_record` model-facing tool
- auto-discovered placeholder feedback domains for active extensions when source metadata is available

## SDK quick start

`getImprovementKit(pi)` is side-effect-free: it creates or returns the shared runtime/API but does not register `/fb`, `/form`, `feedback_record`, or auto-discovery hooks. Only the standalone extension installer (`installImprovementKit`, used by `index.ts`) registers those global Pi surfaces.

```ts
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getImprovementKit } from "../improvement-kit/src/sdk";

export default function myExtension(pi: ExtensionAPI) {
  const kit = getImprovementKit(pi);

  kit.feedback.registerDomain({
    id: "websearch",
    displayName: "Web Search",
    description: "Feedback about search relevance, freshness, and result rendering.",
    categories: [
      { id: "freshness", label: "Freshness", kind: "issue" },
      { id: "relevance", label: "Relevance", kind: "note" },
      { id: "decision", label: "Decision", kind: "decision" },
    ],
    targetTypes: [{ type: "query", label: "Search query" }],
    defaultCategory: "relevance",
  });
}
```

Record feedback programmatically:

```ts
const record = await kit.feedback.record({
  domain: "websearch",
  category: "freshness",
  kind: "issue",
  title: "Stale result surfaced first",
  body: "The top result was from 2021 for a query that needed current docs.",
  target: { type: "query", id: "node fetch timeout" },
  evidence: ["https://example.com/result", "file:logs/search.jsonl:42"],
  severity: "warn",
});
```

## Shared tool-box rendering

Improvement Kit exposes a generic `toolBox` namespace for Pi extension tool renderers. It owns the reusable shell, width-safe line blocks, display mode stores, bounded formatting/extraction helpers, sections, status defaults, debug diagnostics, and renderer factory. Extension-specific semantics stay in the consuming extension.

```ts
import { toolBox } from "@oneopane/improvement-kit";

const modeStore = toolBox.createModeStore({
  modes: ["normal", "compact", "expanded"],
  defaultMode: "normal",
});

const renderers = toolBox.createRenderers({
  modeStore,
  profile: {
    name: "my_tool",
    label: "My Tool",
    family: "data",
    sections: [
      ctx => [{ title: "Result:", lines: [`status: ${ctx.status}`, "ok"] }],
    ],
  },
});
```

Patterns:

- Create one mode store per extension; modes are extension-defined.
- Define profiles with labels, family badges, summaries, section providers, copy-friendly lines, and answer-only behavior.
- Use section providers for domain-specific details instead of hardcoding those semantics in shared code.
- Register `renderers.renderCall` and `renderers.renderResult` on Pi tools.
- Use `toolBox.createLineBlock()` when a custom renderer needs ANSI/display-width-safe lines.

Reserved interactive roadmap types (`ToolBoxAction`, `ToolBoxInteractiveOptions`) are exported for future focusable rows, section toggles, action menus, and copy-summary actions. The current renderer implementation remains non-interactive.

## Schema forms

Forms are usable independently from feedback:

```ts
const result = await kit.forms.collect(ctx, {
  title: "Configure search",
  schema: {
    type: "object",
    required: ["query"],
    properties: {
      query: { type: "string" },
      limit: { type: "integer", default: 10 },
      livecrawl: { type: "string", enum: ["fallback", "preferred"] },
    },
  },
  mode: "auto",
});

if (result.status === "submitted") {
  console.log(result.value);
}
```

Current rich widgets are incremental; complex schemas fall back to a JSON editor while still using validation and skeleton generation.

## Commands

```text
/fb note <text> [--domain id] [--category id] [--target type:id]
/fb decision --topic id --decision text --reason text
/fb annotate --target type:id --note text
/fb protocol <topic> <notes...>
/fb list [--domain id] [--n 20]
/fb find-session <query> [--record]
/fb propose ...
/fb candidates list
/fb proposals list|approve|reject|action|verify|rollback ...
/fb import-pam [path]
/form skeleton|collect|validate ...
```

## Model-facing tool

`feedback_record` stores generic durable feedback. It does not mutate files, approve proposals, or change runtime state.

## Evidence and session search

Evidence refs can be strings or structured refs. Common string forms include:

- `file:path:line-line`
- `artifact:id`
- `session:path-or-id`
- `https://...`
- `text:short note`

Session search is bounded/redacted and constrained by allowed roots. Configure roots with `IMPROVEMENT_KIT_SESSION_ROOTS` (PAM migration also honors `PAM_SESSION_ROOTS`).

## Improvement proposals and safety

Candidates and proposals are generic and approval-gated:

1. Create/upsert an `ImprovementCandidate`.
2. Create an `ImprovementProposal`.
3. A reviewer explicitly approves or rejects with note and evidence.
4. Accepted action metadata can be recorded.
5. Verification/rollback can be recorded.

No proposal action runner executes automatically on approval. No prompt, skill, schema, runbook, or source file is mutated before explicit operator action.

## PAM compatibility

PAM registers a `pam` feedback domain and wraps legacy surfaces through Improvement Kit:

- `/pam fb ...` and legacy `/pam improve`, `/pam annotate`, `/pam protocol`, `/pam session-find`, `/pam think`
- `pam_record_insight`
- PAM learning candidate/proposal services
- PAM legacy import through `/fb import-pam`

Legacy PAM JSONL/MeshStore feedback mirrors are no longer the default source of truth. Set `PAM_FEEDBACK_LEGACY_MIRROR=1` only when older tooling needs the old mirror writes.

## Storage

The default global store is `~/.pi/agent/improvement-kit` unless `IMPROVEMENT_KIT_STORE_DIR` is set. Set `IMPROVEMENT_KIT_STORE_SCOPE=project` to use `.pi/improvement-kit` relative to the current project. Storage uses append-only JSONL events plus compact `state.json` projection.

## Tests

```bash
cd ~/.pi/agent/extensions/improvement-kit
bun test
```
