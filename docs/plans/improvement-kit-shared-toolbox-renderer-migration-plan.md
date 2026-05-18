## Implementation plan: extract reusable tool-box rendering into `../improvement-kit`

### High-level goal

Create a generic tool-box rendering layer in `../improvement-kit` that can be reused by Pi extensions, while keeping PAM-specific semantics in this extension.

Target split:

```text
../improvement-kit
  generic rendering shell, mode store, sections, width/text utilities

./src/ui/renderers.ts or split files
  PAM profiles, PAM durable refs, PAM next commands, PAM activity classification
```

---

# 1. Helper disposition: Pi vs Improvement Kit vs PAM

| Current helper / concept | Current location | Proposed owner | Reason |
|---|---:|---:|---|
| `PiComponent` shape | `src/ui/components.ts` | Pi / `@earendil-works/pi-tui` | Pi already defines `Component` with `render(width)`, `invalidate()`, optional `handleInput`. Do not maintain a duplicate type. |
| `truncateLine()` | `src/ui/components.ts` | Pi / `@earendil-works/pi-tui` | Pi provides `truncateToWidth()`, which is ANSI/display-width aware. Current helper uses string length and can mis-handle ANSI. |
| `textBlock()` | `src/ui/components.ts` | Improvement Kit wrapper over Pi | Pi has `Text`, but `Text` wraps text. Tool boxes need stable pre-split lines plus optional narrow splitting. Keep a tiny `lineBlock()` wrapper using `truncateToWidth()`. |
| `style()`, `bold()` | `src/ui/renderers.ts` | Improvement Kit | Useful generic theme adapter for renderer hooks. Keep minimal and optional. |
| `pamStyledLine()` | `src/ui/renderers.ts` | Split | Generic line styling rules can be configurable; PAM-specific regexes stay in PAM profile/config. |
| `pamNarrowLines()` | `src/ui/renderers.ts` | Improvement Kit | Generic “split on ` · ` / table cells before truncation” behavior is reusable. |
| `compactValue()`, `safeJson()`, `oneLine()`, `valueSize()` | `src/ui/renderers.ts` | Improvement Kit | Generic bounded preview primitives. |
| `findScalar()`, `findObject()`, `findArray()` | `src/ui/renderers.ts` | Improvement Kit | Generic result-shape traversal. |
| `collectPamFields()` | `src/ui/renderers.ts` | PAM adapter or configurable generic collector | Field list is PAM-specific. Generic package can expose `collectFields(value, keys)`. |
| `statusGlyph()`, `statusThemeToken()` | `src/ui/renderers.ts` | Improvement Kit with overrides | Generic statuses are reusable; allow extension override. |
| `PamToolDisplayMode` / mode state | `src/ui/renderers.ts` | Improvement Kit generic mode store | Reusable, but must not be singleton-only. Each extension should own its own store. |
| `activityType()`, `activityCategory()` | `src/ui/renderers.ts` | PAM adapter initially | Current categories are tuned for PAM event shapes. Generic package can support user-supplied activity classifier. |
| `expandedRefLines()`, `manifestInfo()`, `sessionInfo()` | `src/ui/renderers.ts` | PAM adapter | PAM object refs and commands are not generic. |
| `expandedInspectLines()` | `src/ui/renderers.ts` | PAM adapter | Tool names and `/pam` commands are PAM-specific. |
| `appendPamStatusSections()` etc. | `src/ui/renderers.ts` | PAM profiles using generic section-provider API | Do not hardcode in Improvement Kit. |
| `appendDebugSections()` | `src/ui/renderers.ts` | Mostly Improvement Kit | Generic tool renderer diagnostics are reusable; activity type counts should accept classifier. |
| `appendAuditSections()` | `src/ui/renderers.ts` | PAM profile/provider | Audit fields are PAM-shaped. Generic package can expose an audit slot/provider hook. |

---

# 2. Proposed `../improvement-kit` API shape

Add a reusable tool-box module:

```text
../improvement-kit/src/ui/toolBox/
  types.ts
  lineBlock.ts
  formatting.ts
  modes.ts
  extract.ts
  sections.ts
  renderer.ts
  index.ts
```

Export from:

```text
../improvement-kit/index.ts
../improvement-kit/src/sdk.ts
```

Proposed public API is exported under a `toolBox` namespace rather than as a large set of root-level symbols. This keeps Improvement Kit's package root organized while making the shared renderer easy to discover:

```ts
import { toolBox } from "@lifeos/improvement-kit";

const modeStore = toolBox.createModeStore({
  modes: ["normal", "compact", "expanded", "debug", "audit"],
  defaultMode: "normal",
});
```

The shared package should not impose one global mode list. Each extension defines its own supported modes, using common names where helpful.

```ts
export type ToolBoxMode = string;

export interface ToolBoxModeStore<TMode extends string = string> {
  get(): TMode;
  set(mode: TMode): TMode;
  cycle(): TMode;
  list(): TMode[];
}

export function createModeStore<TMode extends string = string>(options: {
  modes: readonly TMode[];
  defaultMode: TMode;
}): ToolBoxModeStore<TMode>;

export const standardModes = [
  "normal",
  "compact",
  "expanded",
  "debug",
  "audit",
  "copy-friendly",
  "answer-only",
] as const;

export interface ToolBoxProfile {
  name?: string;
  label: string;
  family?: string;
  argPriority?: string[];

  answerOnly?: boolean;

  summarize?: ToolBoxSummaryProvider;
  status?: ToolBoxStatusProvider;
  sections?: ToolBoxSectionProvider[];
  debugSections?: ToolBoxSectionProvider[];
  auditSections?: ToolBoxSectionProvider[];
  copyLines?: ToolBoxLinesProvider;

  lineStyle?: ToolBoxLineStyleProvider;
}

export interface ToolBoxRenderConfig {
  modeStore: ToolBoxModeStore;
  profile: ToolBoxProfile;
  defaultArgPriority?: string[];
  defaultSections?: ToolBoxSectionProvider[];
  defaultDebugSections?: ToolBoxSectionProvider[];
  statusGlyph?: (status: string) => string;
  statusThemeToken?: (status: string) => string;
  getDetails?: (result: unknown) => Record<string, unknown>;
  getText?: (result: unknown) => string | undefined;
}

export function createRenderers(config: ToolBoxRenderConfig): {
  renderCall(args: unknown, theme?: unknown, context?: unknown): Component;
  renderResult(result: unknown, options?: ToolBoxResultOptions, theme?: unknown, context?: unknown): Component;
};
```

Section abstraction:

```ts
export interface ToolBoxSection {
  title: string;
  lines: string[];
  priority?: number;
}

export interface ToolBoxRenderContext {
  result: unknown;
  details: Record<string, unknown>;
  profile: ToolBoxProfile;
  mode: string;
  options: {
    expanded?: boolean;
    isPartial?: boolean;
  };
  theme?: unknown;
  context?: unknown;
  helpers: ToolBoxHelpers;
}

export type ToolBoxSectionProvider =
  (ctx: ToolBoxRenderContext) => ToolBoxSection[] | undefined;
```

For appender-style compatibility:

```ts
export type ToolBoxAppender =
  (builder: ToolBoxSectionBuilder, ctx: ToolBoxRenderContext) => void;
```

But prefer pure section providers for testability.

---

# 3. Step-by-step implementation plan

## Step 1 — Record baseline inventory

**What**

Create an implementation inventory before moving code.

**How**

Inspect and summarize current responsibilities in:

```text
src/ui/renderers.ts
src/ui/components.ts
test/renderers.test.ts
src/registerUi.ts
src/ui/commandMetadata.ts
../improvement-kit/package.json
../improvement-kit/src/**
```

Also note relevant Pi APIs from:

```text
/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md
/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md
```

**Acceptance**

- A short migration note exists, probably:

```text
docs/plans/tool-box-renderer-extraction-plan.md
```

- It lists:
  - generic helpers
  - PAM-specific helpers
  - Pi-provided replacements

---

## Step 2 — Add direct Pi TUI dependency to Improvement Kit if needed

**What**

Ensure `../improvement-kit` can import Pi TUI utilities directly.

**How**

Edit:

```text
../improvement-kit/package.json
```

Add direct dependency if absent:

```json
"@earendil-works/pi-tui": "<compatible-version>"
```

Reason: docs recommend importing `Component`, `truncateToWidth`, `visibleWidth`, `wrapTextWithAnsi`, `Text`, etc. from `@earendil-works/pi-tui`.

**Acceptance**

From `../improvement-kit`:

```bash
bun test test
```

still passes.

---

## Step 3 — Add generic tool-box type definitions

**What**

Create generic types without implementation.

**How**

Add:

```text
../improvement-kit/src/ui/toolBox/types.ts
```

Define:

- `ToolBoxMode`
- `ToolBoxModeStore`
- `ToolBoxProfile`
- `ToolBoxSection`
- `ToolBoxSectionProvider`
- `ToolBoxAppender`
- `ToolBoxRenderContext`
- `ToolBoxHelpers`
- renderer hook types compatible with Pi

Use Pi’s `Component` type from `@earendil-works/pi-tui`.

**Acceptance**

- TypeScript imports compile.
- No behavior change.
- No PAM files edited yet.

---

## Step 4 — Add line/block rendering primitive using Pi width helpers

**What**

Extract `pamTextBlock()` / `textBlock()` behavior into Improvement Kit, but use Pi’s ANSI-safe width utilities.

**How**

Add:

```text
../improvement-kit/src/ui/toolBox/lineBlock.ts
```

Implement:

```ts
createLineBlock(lines, options)
```

Use:

```ts
truncateToWidth()
visibleWidth()
wrapTextWithAnsi()
```

from `@earendil-works/pi-tui`.

Support options:

```ts
{
  styleLine?: (line, theme) => string;
  splitNarrowLine?: (line, width) => string[];
  theme?: unknown;
}
```

**Acceptance**

Add tests:

```text
../improvement-kit/test/tool-box-line-block.test.ts
```

Validate:

- lines never exceed width
- ANSI styling does not break truncation
- narrow split on ` · ` works
- table-like cells split before truncation

Command:

```bash
cd ../improvement-kit && bun test test/tool-box-line-block.test.ts
```

---

## Step 5 — Add generic formatting utilities

**What**

Move generic formatting helpers.

**How**

Add:

```text
../improvement-kit/src/ui/toolBox/formatting.ts
```

Include:

- `safeJson`
- `oneLine`
- `compactValue`
- `valueSize`
- `previewLines`
- `compactArgValue`
- `expandedArgLines`
- `tableCell`
- `entriesByPriority`
- `formatDuration`

Avoid PAM names.

**Acceptance**

Tests cover:

- long scalar truncation
- JSON fallback on circular-ish structures where possible
- line caps
- byte/KB labels
- priority ordering

Command:

```bash
cd ../improvement-kit && bun test test/tool-box-formatting.test.ts
```

---

## Step 6 — Add generic object extraction utilities

**What**

Extract shape traversal helpers without PAM field assumptions.

**How**

Add:

```text
../improvement-kit/src/ui/toolBox/extract.ts
```

Implement:

- `asRecord`
- `firstContentText`
- `findScalar`
- `findObject`
- `findArray`
- `collectFields(value, keys, options?)`

`collectFields` accepts keys from the consuming extension:

```ts
collectFields(details, ["runId", "invocationId"])
```

**Acceptance**

Tests validate:

- bounded recursion
- arrays handled
- first match behavior
- configurable key collection
- no hardcoded PAM keys

---

## Step 7 — Add extension-defined mode store

**What**

Move display mode state into a reusable per-extension store. The shared package must not hardcode a required global mode list; each extension defines its own supported modes.

**How**

Add:

```text
../improvement-kit/src/ui/toolBox/modes.ts
```

Implement:

```ts
toolBox.createModeStore({
  modes: ["normal", "compact", "expanded"],
  defaultMode: "normal"
})
```

Also export `toolBox.standardModes` as a convenience list, not a requirement. Do not use a module-level singleton as the only API.

**Acceptance**

Tests validate:

- default mode
- custom mode names are accepted when declared by the extension
- set unknown mode throws
- cycle order follows the extension-provided mode list
- multiple stores are independent

---

## Step 8 — Add generic section builder/provider abstraction

**What**

Create the core abstraction for replacing PAM hardcoded appenders.

**How**

Add:

```text
../improvement-kit/src/ui/toolBox/sections.ts
```

Implement:

```ts
section(title, lines)
appendSection(builder, title, lines)
createSectionBuilder()
renderSections(sections)
```

Also provide adapter:

```ts
fromAppender(appender): ToolBoxSectionProvider
```

This lets PAM migrate existing `appendXSections(lines, ...)` functions incrementally.

**Acceptance**

Tests validate:

- empty sections are skipped
- section order is stable
- priority sorting works if included
- appender adapter works

---

## Step 9 — Add generic status normalization defaults

**What**

Extract generic status behavior while allowing overrides.

**How**

Add to:

```text
../improvement-kit/src/ui/toolBox/renderer.ts
```

or separate:

```text
../improvement-kit/src/ui/toolBox/status.ts
```

Implement defaults:

- `normalizeToolBoxStatus(details, context, isPartial)`
- `defaultStatusGlyph(status)`
- `defaultStatusThemeToken(status)`

Keep status names generic:

```ts
completed | running | failed | error | timeout | warning | cancelled | paused
```

**Acceptance**

Tests validate timeout uses `◷`, warning uses `⚠`, etc.

---

## Step 10 — Add generic call renderer factory

**What**

Move the reusable `renderCall` shell into Improvement Kit.

**How**

In:

```text
../improvement-kit/src/ui/toolBox/renderer.ts
```

Implement call rendering:

- family badge
- label
- compact args
- expanded args
- compact mode suppresses expanded arguments
- accepts `argPriority`
- uses `context.toolCallId`, `argsComplete`, `executionStarted`

No PAM field names except through config.

**Acceptance**

Improvement Kit tests validate:

- collapsed one-line call
- expanded call with arguments
- compact mode ignores expanded context
- arg priority works
- long args are bounded

---

## Step 11 — Add generic result renderer pipeline

**What**

Create reusable result renderer flow.

**How**

In:

```text
../improvement-kit/src/ui/toolBox/renderer.ts
```

Implement:

1. derive details
2. derive status
3. render prefix
4. render compact summary
5. apply generic mode mechanics:
   - `compact`: suppress detailed sections
   - `expanded`: force normal section providers
   - `debug`: call extension-provided debug providers plus optional generic diagnostics
   - `audit`: call extension-provided audit providers; audit semantics are extension-defined
   - `copy-friendly`: call configured copy provider or default plain summary
   - `answer-only`: call configured text extractor when profile opts in
6. call profile/default section providers

Generic result renderer should know nothing about PAM and should treat modes as extension-defined strings. It may recognize conventional names for default mechanics, but extensions own their exact mode list and semantics.

**Acceptance**

Tests validate:

- compact result is one line
- expanded mode forces sections
- debug mode adds generic diagnostics
- an extension-defined `audit` mode calls configured audit providers without built-in PAM assumptions
- answer-only uses configured `answerOnly` / `getText`
- copy-friendly uses configured `copyLines` or default summary

---

## Step 12 — Add generic debug provider

**What**

Move generic debug diagnostics into Improvement Kit.

**How**

Add built-in provider:

```ts
defaultDebugSectionProvider(ctx)
```

It should include:

- `toolCallId`
- `argsComplete`
- `executionStarted`
- `expanded`
- `isPartial`
- result keys
- details keys

Optional activity type counts should use config:

```ts
activityItems?: (details) => unknown[]
activityType?: (item) => string
```

**Acceptance**

Tests validate bounded activity type counts with caller-supplied classifier.

---

## Step 13 — Export Improvement Kit tool-box API under `toolBox`

**What**

Make the shared package consumable through a namespaced API.

**How**

Edit:

```text
../improvement-kit/src/ui/toolBox/index.ts
../improvement-kit/src/sdk.ts
../improvement-kit/index.ts
```

Export a namespace object from the package root and SDK surface:

```ts
// ../improvement-kit/src/ui/toolBox/index.ts
export { createLineBlock } from "./lineBlock";
export { createModeStore, standardModes } from "./modes";
export { createRenderers } from "./renderer";
export * from "./types";

// ../improvement-kit/index.ts and src/sdk.ts
export * as toolBox from "./src/ui/toolBox";
```

Avoid scattering many tool-box symbols at the package root. Consumers should write:

```ts
import { toolBox } from "@lifeos/improvement-kit";

const renderers = toolBox.createRenderers(...);
```

**Acceptance**

Add a smoke test importing from package root.

```text
../improvement-kit/test/tool-box-exports.test.ts
```

Command:

```bash
cd ../improvement-kit && bun test test/tool-box-exports.test.ts
```

The test asserts `toolBox.createRenderers`, `toolBox.createModeStore`, and `toolBox.createLineBlock` are exported.

---

## Step 14 — Add PAM adapter/profile module

**What**

Keep PAM-specific behavior in PAM, but express it through the new section-provider API.

**How**

Add:

```text
src/ui/pamToolBoxProfiles.ts
```

Move or define:

- `PamToolFamily`
- `toolFamilyFor`
- `pamToolProfile`
- PAM field collection keys
- `manifestInfo`
- `sessionInfo`
- `expandedRefLines`
- `expandedInspectLines`
- `expandedOutcomeLines`
- `expandedUsageLines`
- `expandedBudgetLines`
- `expandedActivityLines`
- PAM section providers:
  - call agent default
  - status
  - background spawn/status
  - record insight
  - agent list
  - typed run
  - parallel
  - audit

Each provider should return `ToolBoxSection[]`.

**Acceptance**

No behavior change yet. Existing tests may still use old `src/ui/renderers.ts`.

---

## Step 15 — Replace PAM renderer internals with Improvement Kit factory

**What**

Refactor `src/ui/renderers.ts` to become a thin adapter.

**How**

Edit:

```text
src/ui/renderers.ts
```

Keep current public exports stable:

```ts
pamToolRenderers
pamToolCallRenderer
pamToolResultRenderer
getPamToolDisplayMode
setPamToolDisplayMode
cyclePamToolDisplayMode
...
```

Internally:

```ts
import { toolBox } from "../../../improvement-kit";

const pamModeStore = toolBox.createModeStore({
  modes: ["normal", "compact", "expanded", "debug", "audit", "copy-friendly", "answer-only"],
  defaultMode: "normal",
});

export function pamToolRenderers(config) {
  const profile = pamToolProfile(config);
  return toolBox.createRenderers({
    modeStore: pamModeStore,
    profile,
    ...
  });
}
```

**Acceptance**

Run:

```bash
bun test test/renderers.test.ts
```

Expected: no snapshot/behavior regressions unless tests are intentionally updated for harmless formatting differences.

---

## Step 16 — Wire PAM display mode commands to shared mode store

**What**

Keep `/pam ui mode`, `/pam ui cycle`, `/pam ui activity` behavior unchanged.

**How**

Inspect/edit:

```text
src/registerUi.ts
src/ui/commandMetadata.ts
```

Ensure exported PAM functions still exist, even if they delegate to `pamModeStore`.

**Acceptance**

Tests that cover command metadata and public surface pass:

```bash
bun test test/public-surface.test.ts test/renderers.test.ts
```

---

## Step 17 — Update PAM renderer tests for adapter boundary

**What**

Keep existing behavioral coverage, but add focused tests proving PAM is using shared renderer APIs correctly.

**How**

Edit:

```text
test/renderers.test.ts
```

Add/keep tests for:

- compact call/result rows
- `pam_status` sections
- timeout glyph
- debug diagnostics
- audit sections
- canonical refs
- artifact suggestions
- width behavior
- mode cycling

Avoid testing Improvement Kit internals here; those belong in `../improvement-kit/test`.

**Acceptance**

```bash
bun test test/renderers.test.ts
```

passes.

---

## Step 18 — Full Improvement Kit test suite

**What**

Validate the shared package independently.

**How**

Run:

```bash
cd ../improvement-kit
bun test test
```

**Acceptance**

All Improvement Kit tests pass.

---

## Step 19 — Full PAM test suite

**What**

Validate migration did not break PAM.

**How**

Run from PAM:

```bash
bun test test
```

**Acceptance**

All PAM tests pass.

---

## Step 20 — Documentation update

**What**

Document the new shared `toolBox` namespace API and PAM adapter pattern.

**How**

Add or edit:

```text
../improvement-kit/README.md
docs/plans/pam-tool-call-box-ui-ux-implementation-notes.md
```

Include:

- how to create a mode store
- how to define profiles
- how to add section providers
- how to register renderers in a Pi extension
- what stays extension-specific

**Acceptance**

Docs include a minimal example:

```ts
import { toolBox } from "@lifeos/improvement-kit";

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
      ctx => [{ title: "Result:", lines: ["ok"] }]
    ],
  },
});
```

---

## Step 21 — Add the interactive tool-box roadmap hooks, without blocking renderer extraction

**What**

Reserve API space for interactive tool-box components so Improvement Kit can later support focusable rows, section toggles, action menus, copy summary actions, and per-row state. Do not implement the full interactive system in the first renderer extraction unless the non-interactive migration is already stable.

**How**

Add lightweight types under the same namespace:

```text
../improvement-kit/src/ui/toolBox/interactiveTypes.ts
```

Define extension-facing concepts such as:

```ts
export interface ToolBoxAction {
  id: string;
  label: string;
  description?: string;
  run?: () => void | Promise<void>;
}

export interface ToolBoxInteractiveOptions {
  actions?: ToolBoxAction[];
  collapsibleSections?: boolean;
  copySummary?: () => string;
}
```

Export these from `toolBox`, but keep the first concrete renderer implementation non-interactive unless a follow-up task explicitly implements interactive components. This keeps the API direction compatible with the resolved decision that interactive components belong in the shared package over time.

**Acceptance**

- Types are exported under `toolBox`.
- No current PAM behavior changes.
- A follow-up checklist exists in docs for the first interactive feature, likely one of:
  - section toggles
  - action menu
  - copy summary
  - per-row focus

---

# 4. PAM consumption after migration

Expected final PAM shape:

```text
src/ui/renderers.ts
  stable public exports
  delegates to shared tool-box renderer

src/ui/pamToolBoxProfiles.ts
  PAM profiles and section providers

src/ui/pamToolBoxRefs.ts
  manifest/session/ref/next-command extraction

src/ui/pamToolBoxActivity.ts
  PAM activity classification/filtering
```

Example:

```ts
import { toolBox } from "../../../improvement-kit";

const pamModeStore = toolBox.createModeStore({
  modes: ["normal", "compact", "expanded", "debug", "audit", "copy-friendly", "answer-only"],
  defaultMode: "normal",
});

export function getPamToolDisplayMode() {
  return pamModeStore.get();
}

export function setPamToolDisplayMode(mode: PamToolDisplayMode) {
  return pamModeStore.set(mode);
}

export function cyclePamToolDisplayMode() {
  return pamModeStore.cycle();
}

export function pamToolRenderers(config?: PamToolRendererConfig) {
  const profile = pamToolProfile(config);

  return toolBox.createRenderers({
    modeStore: pamModeStore,
    profile,
    defaultArgPriority: PAM_CALL_ARG_PRIORITY,
    getDetails: result => asRecord((result as any)?.details),
    getText: firstContentText,
    defaultSections: pamDefaultSectionProviders,
    defaultDebugSections: [pamActivityDebugProvider],
  });
}
```

---

# 5. Testing strategy

## Improvement Kit tests

Add:

```text
../improvement-kit/test/tool-box-line-block.test.ts
../improvement-kit/test/tool-box-formatting.test.ts
../improvement-kit/test/tool-box-extract.test.ts
../improvement-kit/test/tool-box-modes.test.ts
../improvement-kit/test/tool-box-sections.test.ts
../improvement-kit/test/tool-box-renderer.test.ts
../improvement-kit/test/tool-box-exports.test.ts
```

Run:

```bash
cd ../improvement-kit
bun test test
```

## PAM tests

Keep and update:

```text
test/renderers.test.ts
test/public-surface.test.ts
```

Run:

```bash
bun test test/renderers.test.ts
bun test test/public-surface.test.ts
bun test test
```

---

# 6. Risks, assumptions, open questions

## Risks

1. **ANSI width behavior changes**
   - Moving from string-length truncation to `truncateToWidth()` may slightly alter output.
   - Mitigation: update tests to assert semantic content, not exact spacing.

2. **Over-generalizing too early**
   - A generic renderer can become complicated if it tries to model PAM directly.
   - Mitigation: shared package provides shell + providers; PAM owns domain semantics.

3. **Import/package boundary**
   - `../improvement-kit` is currently private and used by relative imports.
   - Mitigation: first support relative monorepo import; later package with formal exports.

4. **Mode state coupling**
   - Singleton mode state would conflict across extensions.
   - Mitigation: use `toolBox.createModeStore()` per extension with extension-defined mode lists.

5. **Pi API version compatibility**
   - `@earendil-works/pi-tui` APIs like `truncateToWidth()` need version alignment.
   - Mitigation: add direct dependency and tests.

## Assumptions

- Other Pi extensions can depend on `../improvement-kit` or a future packaged form.
- Pi renderer hooks continue to accept components with `render(width)` and `invalidate()`.
- PAM public exports should remain stable for existing registration code.

## Resolved design decisions

1. **Export namespace:** Improvement Kit should expose this API under a `toolBox` namespace, not as many root-level exports.
2. **Modes:** Each extension defines its own supported mode list. Improvement Kit can provide conventional mode names as helpers, but must not impose a global list.
3. **Audit semantics:** Audit mode is extension-defined. The shared renderer can recognize an `audit` mode name and call audit providers, but it should not hardcode PAM-style manifest/session/policy concepts.
4. **Interactive roadmap:** The shared package should include interactive tool-box components over time, not only non-interactive renderers. The first extraction can focus on non-interactive renderer hooks, but the namespace/API should leave room for focusable rows, action menus, section toggles, and copy actions.
5. **Pi core relationship:** In theory this belongs in Pi core if contributing upstream. For now, Improvement Kit is the practical incubation package; keep the API close to Pi `Component` conventions so it can migrate upstream later if desired.

## Remaining open questions

1. What exact interactive surface should come first after renderer extraction: section toggles, action menu, copy summary, or per-row focus?
2. Should `toolBox` eventually expose package-level persistence helpers for mode state, or should extensions keep persistence entirely local?
3. What compatibility policy should Improvement Kit use if Pi core later introduces an equivalent tool-box API?
