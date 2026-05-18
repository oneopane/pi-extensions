# PAM Dashboard Modal + User Manual UI Report

## Summary

The current `/pam dashboard` command renders telemetry as a persistent widget plus an inline notification. Pi’s extension APIs support a better design: make the dashboard a focused keyboard-driven modal using `ctx.ui.custom(..., { overlay: true })`, with a fallback to text notifications in non-interactive modes. PAM already uses this overlay approach for object inspection in `src/ui/inspectView.ts`; the dashboard should move to the same object-centric modal pattern.

Decision update: use Pi’s native `Markdown` TUI component for `docs/pam-user-manual.md`. Do **not** vendor or depend on `pi-markdown-preview`, Pandoc, Puppeteer, Chromium, browser screenshots, or PDF export for this dashboard/manual work.

This report covers the relevant Pi APIs, how to use them, current PAM implementation touchpoints, and a menu of dashboard/manual features we could incorporate.

## Sources reviewed

- Pi extension docs: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`
- Pi TUI docs: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md`
- Pi keybindings docs: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/keybindings.md`
- Pi example extensions:
  - `examples/extensions/overlay-test.ts`
  - `examples/extensions/overlay-qa-tests.ts`
  - `examples/extensions/summarize.ts`
  - `examples/extensions/snake.ts`
- TUI type declarations:
  - `node_modules/@earendil-works/pi-tui/dist/tui.d.ts`
  - `node_modules/@earendil-works/pi-tui/dist/index.d.ts`
  - `node_modules/@earendil-works/pi-tui/dist/components/markdown.d.ts`
  - `node_modules/@earendil-works/pi-tui/dist/components/select-list.d.ts`
- Current PAM dashboard/UI code:
  - `src/registerSupport.ts`
  - `src/registerUi.ts`
  - `src/services/runs.ts`
  - `src/ui/components.ts`
  - `src/ui/inspectView.ts`
  - `src/ui/objectShell.ts`
  - `src/ui/objectList.ts`
- PAM manual: `docs/pam-user-manual.md`

## Current PAM dashboard behavior

Current command path:

```text
/pam dashboard
  -> handleDashboard()
  -> refreshPamUi()
  -> dashboardLines()
  -> setWidget(ctx, "pam-dashboard", lines)
  -> notify(ctx, lines.join("\n"), "info")
  -> sendCustom(pi, ctx, "pam-status-snapshot", ...)
```

Relevant code:

- `src/registerUi.ts`: `handleDashboard` sets the `pam-dashboard` widget and emits a custom message.
- `src/registerSupport.ts`: `dashboardLines(snapshot)` creates static text lines.
- `src/registerSupport.ts`: `refreshPamUi(ctx)` also updates footer status and the quiet attention widget.
- `src/services/runs.ts`: `statusSnapshotService(ctx)` collects runs, queue state, failures, gate state, backend, and annotations.

The design intent in the existing docs is already aligned with your request: quiet default UI, full telemetry only when explicitly requested. The next step is to make that explicit telemetry a modal, not an inline widget.

## Relevant Pi APIs

### 1. Slash command registration

Use `pi.registerCommand()` for `/pam dashboard`, `/pam manual`, or shortcuts.

```ts
pi.registerCommand("pam:dashboard", {
  description: "Open PAM dashboard modal.",
  handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleDashboard(args, ctx)),
});
```

The existing `/pam` namespace dispatch in `src/registerUi.ts` should continue to route `dashboard` to the new modal opener.

### 2. Custom modal/overlay UI

Use `ctx.ui.custom()` with `overlay: true`.

```ts
const result = await ctx.ui.custom<DashboardResult | null>(
  (tui, theme, keybindings, done) =>
    new PamDashboardModal({ tui, theme, keybindings, done, initialSnapshot }),
  {
    overlay: true,
    overlayOptions: {
      anchor: "center",
      width: "90%",
      maxHeight: "85%",
      margin: 1,
      visible: (termWidth) => termWidth >= 80,
    },
  },
);
```

This gives us a separate focused surface rather than content inside the session transcript or persistent widget area.

### 3. Component interface

Every custom TUI component implements:

```ts
interface Component {
  render(width: number): string[];
  handleInput?(data: string): void;
  wantsKeyRelease?: boolean;
  invalidate(): void;
}
```

Important rules:

- Each rendered line must not exceed the `width` passed to `render(width)`.
- Use `truncateToWidth`, `visibleWidth`, and `wrapTextWithAnsi` from `@earendil-works/pi-tui`.
- Call `tui.requestRender()` after state changes in `handleInput`.
- Implement `dispose()` if the modal starts timers, processes, or nested overlays.

### 4. Keyboard input

Use `matchesKey()` and `Key` from `@earendil-works/pi-tui`:

```ts
import { matchesKey, Key } from "@earendil-works/pi-tui";

handleInput(data: string) {
  if (matchesKey(data, Key.escape) || data === "q") this.done(null);
  else if (matchesKey(data, Key.up)) this.move(-1);
  else if (matchesKey(data, Key.down)) this.move(1);
  else if (matchesKey(data, Key.enter)) this.activate();
}
```

Useful default keybinding IDs from Pi:

- `tui.select.up`: `up`
- `tui.select.down`: `down`
- `tui.select.pageUp`: `pageUp`
- `tui.select.pageDown`: `pageDown`
- `tui.select.confirm`: `enter`
- `tui.select.cancel`: `escape`, `ctrl+c`
- `app.interrupt`: `escape`
- `app.tools.expand`: `ctrl+o`

Use `keyHint()` / `keyText()` from `@earendil-works/pi-coding-agent` when rendering help text that should respect user-customized keybindings.

### 5. Built-in components we can reuse

From `@earendil-works/pi-tui`:

- `Container`: vertical component composition.
- `Text`: wrapped text block.
- `Markdown`: markdown rendering with syntax highlighting.
- `SelectList`: selectable, scrollable list with filtering support.
- `SettingsList`: settings/toggle UI.
- `Input` / `Editor`: text input components if we add search/filter panes.
- `Spacer`, `Box`, `TruncatedText`, `Image` as needed.

From `@earendil-works/pi-coding-agent`:

- `DynamicBorder`: themed borders used by examples and current PAM object UI.
- `getMarkdownTheme()`: theme adapter for `Markdown`.
- `keyHint()` / `keyText()` / `rawKeyHint()`.

### 6. Overlay options

`OverlayOptions` supports:

```ts
{
  width?: number | `${number}%`;
  minWidth?: number;
  maxHeight?: number | `${number}%`;
  anchor?: "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right" | "top-center" | "bottom-center" | "left-center" | "right-center";
  offsetX?: number;
  offsetY?: number;
  row?: number | `${number}%`;
  col?: number | `${number}%`;
  margin?: number | { top?: number; right?: number; bottom?: number; left?: number };
  visible?: (termWidth: number, termHeight: number) => boolean;
  nonCapturing?: boolean;
}
```

`ctx.ui.custom()` also supports `onHandle(handle)`, where the handle can:

- `hide()` permanently remove the overlay;
- `setHidden(true|false)` temporarily hide/show it;
- `focus()` / `unfocus()`;
- `isFocused()` / `isHidden()`.

The `overlay-qa-tests.ts` example shows non-capturing overlays, stacked overlays, focus cycling, streaming output, scroll offsets, and live timers.

### 7. Markdown manual rendering

Use `Markdown` with `getMarkdownTheme()`:

```ts
import { getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import { Markdown } from "@earendil-works/pi-tui";

const md = new Markdown(manualText, 1, 1, getMarkdownTheme());
const rendered = md.render(width);
```

`Markdown` renders all lines, but it does not provide a complete modal reader by itself. For `docs/pam-user-manual.md`, we should wrap it in a `ScrollableMarkdownPane` that:

1. renders markdown to full lines for the current width;
2. slices visible lines based on `scrollOffset` and available height;
3. handles `up/down`, `pageUp/pageDown`, `home/end`, `/` search, `n/N` next/previous result;
4. uses `tui.requestRender()` after scroll/search changes.

### 8. Status, widgets, and messages

For the modal redesign:

- Keep `ctx.ui.setStatus("pam", ...)` for the footer summary.
- Keep the quiet attention widget behavior from `refreshPamUi()`.
- Stop using `setWidget("pam-dashboard", ...)` for `/pam dashboard` except perhaps behind an explicit legacy flag.
- Avoid `pi.sendMessage(... display: true ...)` for routine dashboard opens, otherwise it still puts dashboard artifacts into the transcript. If a durable snapshot is needed, use `display: false` or only emit on explicit export/copy action.

### 9. Mode behavior and fallback

Pi modes differ:

- Interactive mode: full TUI, best modal support.
- RPC mode: UI sub-protocol exists, but TUI-specific behavior can be host-dependent.
- JSON/print mode: UI methods are no-op or unavailable.

Implementation should check:

```ts
if (!ctx.hasUI || typeof ctx.ui?.custom !== "function") {
  notify(ctx, dashboardLines(snapshot).join("\n"), "info");
  return snapshot;
}
```

## Recommended architecture

### New files

```text
src/ui/dashboardView.ts
src/ui/manualView.ts
src/ui/scrollPane.ts        # optional shared scroll/search utility
```

### Dashboard command flow

```text
handleDashboard(args, ctx)
  -> const snapshot = await refreshPamUi(ctx)
  -> if UI: await openPamDashboardModal(pi, ctx, serviceContextForPi(ctx), snapshot)
  -> else: notify text fallback
```

### Dashboard modal component

Potential shape:

```ts
type DashboardTab = "overview" | "attention" | "runs" | "queue" | "failures" | "annotations" | "manual" | "help";

class PamDashboardModal implements Component {
  private tab: DashboardTab = "overview";
  private selected = 0;
  private filter = "";
  private snapshot: PamStatusSnapshot;
  private manual?: ScrollableMarkdownPane;

  render(width: number): string[] { /* header + tabs + body + footer help */ }
  handleInput(data: string): void { /* navigation + actions */ }
  invalidate(): void { /* clear caches */ }
  dispose(): void { /* clear refresh interval if any */ }
}
```

### Manual modal/component

Manual and dashboard are separate overlay modes, not simultaneous panes.

1. Standalone `/pam manual` opens only the user manual; `q`/`esc` closes it.
2. From `/pam dashboard`, `m` or the Manual entry closes the dashboard overlay, opens the manual overlay, and offers a back action to reopen the dashboard.

The dashboard must not remain visible underneath a dashboard-launched manual except as the normal transcript background behind the active overlay. Avoid stacked dashboard+manual overlays for this flow.

### Data services to reuse

- `statusSnapshotService(serviceCtx)` for status, queue, active run, failures, annotations.
- `attentionProjectionService(serviceCtx, { limit })` for attention items.
- `searchPamObjects`, `listPamObjects`, `inspectPamObject` for drill-down.
- Existing object inspector `openPamObjectInspector(...)` for selecting runs, invocations, revisions, policies, etc.

## Proposed keyboard model

Global dashboard keys:

| Key | Action |
|---|---|
| `esc`, `q` | Close modal |
| `?` | Toggle help/manual quick reference |
| `tab`, `shift+tab` | Cycle tabs |
| `1`..`8` | Jump to tab |
| `r` | Refresh snapshot |
| `l` | Toggle live refresh/polling |
| `/` | Enter filter/search mode |
| `up/down` | Move selection or scroll |
| `pageUp/pageDown` | Page list/manual |
| `home/end` | Top/bottom |
| `enter` | Activate selected item/action |
| `o` | Open/inspect selected object |
| `t` | Timeline for selected object |
| `g` | Topology for selected object |
| `L` | Lineage for selected object |
| `p` | Explain policy for selected object |
| `m` | Close dashboard and open manual modal |
| `c` | Copy selected ref/command to editor or clipboard-like editor insert |

Manual-specific keys:

| Key | Action |
|---|---|
| `q`, `esc` | Close direct `/pam manual`; back to dashboard when launched from dashboard |
| `b` | Back to dashboard when launched from dashboard |
| `up/down` | Scroll line |
| `pageUp/pageDown` | Scroll page |
| `home/end` | Start/end manual |
| `/` | Search manual |
| `n` / `N` | Next/previous search match |
| `[` / `]` | Previous/next heading |
| `enter` on command block | Insert/copy command into editor |

## Feature/design options

### A. Dashboard structure

1. **Overview tab**
   - Backend, store path, latest policy gate, active run, counts.
   - Compact status cards: runs, tasks, queue, attention, annotations.
   - “Next best action” derived from attention state.

2. **Attention tab**
   - List critical/error/warn items first.
   - Enter opens `openPamObjectInspector` on selected attention item.
   - Ack/resolve actions if available later.

3. **Runs tab**
   - Recent runs with status glyphs.
   - Filter by status: running, failed, blocked, succeeded.
   - Enter inspect; `t` timeline; `g` topology; `L` lineage.

4. **Queue tab**
   - Inbox/outbox counts.
   - Next task ID and running task IDs.
   - Optional dispatch action for queued task with confirmation.

5. **Failures tab**
   - Recent failed/blocked tasks and failure events.
   - One-key inspect related run/task.
   - “Explain likely cause” panel based on projection/policy/failure type.

6. **Policies/Gates tab**
   - Latest gate state.
   - Recent policy decisions if available.
   - `p` opens policy trace for selected object.

7. **Annotations tab**
   - Recent annotations/insights.
   - Filter by severity/classification.
   - Jump to referenced objects when metadata exists.

8. **Manual entry point**
   - Row/action that transitions to the standalone manual modal.
   - Do not embed the manual inside the dashboard two-pane layout.

### B. Layout designs

1. **Single-column modal**
   - Header + tabs + body + footer help.
   - Easiest to implement and test.

2. **Two-pane dashboard modal**
   - Left: dashboard section navigation and selectable rows.
   - Right: selected-row details/preview and action hints.
   - Better for wide terminals; degrade to single-column under about 100–110 columns.
   - Manual remains its own floating overlay, not the right-hand pane.

3. **Command-center layout**
   - Top status cards, middle selectable object lists, bottom help/actions.
   - Strong fit for dashboard semantics.

4. **Side panel overlay**
   - `anchor: "right-center"`, width 40–50%.
   - Good for keeping transcript visible, but less “modal dashboard”.

5. **Stacked overlays**
   - Main dashboard modal plus non-capturing timer/status overlay or help card.
   - Useful later, but not needed for MVP.

### C. Manual/help features

1. Full scrollable manual viewer.
2. Heading outline navigator.
3. Search across manual.
4. “Recipes” extracted from manual sections.
5. Command snippets that can be inserted into the editor.
6. Context-sensitive help: when on Runs tab, show “Inspect a failed run” section.
7. Quick reference overlay for refs/object types.
8. Troubleshooting table view.
9. “Open manual at section” from dashboard state, e.g. failed run -> troubleshooting/policy/run sections.
10. Manual reload key for docs edits without `/reload`.

### D. Object interactions

1. Inspect selected object.
2. Open timeline/topology/lineage.
3. Explain policy.
4. Open manifest for selected invocation.
5. Replay manifest when enabled, with confirmation.
6. Approve draft revision when selected and enabled, with confirmation.
7. Copy object ref to editor.
8. Insert suggested `/pam ...` command into editor.
9. Browse related objects without leaving dashboard.
10. Breadcrumb/back stack for drilled-in objects.

### E. Run/queue controls

1. Refresh snapshot.
2. Live refresh toggle with interval, e.g. 2s or 5s.
3. Pause live refresh while user is scrolling.
4. Dispatch next queued task with confirmation.
5. Show active run progress summary.
6. Open monitor projection for active run.
7. Cancel/pause/resume durable program runs if/when actions exist.
8. Show queue “age” and stale items.

### F. Search/filtering

1. Local filter within current tab.
2. Global PAM object search using `searchPamObjects`.
3. Filter syntax: `status:failed`, `type:run`, `agent:foo` later.
4. Manual search separate from object search.
5. Saved/recent filters via extension state if useful.

### G. Visual/status design

1. Status glyphs: `!` failed/blocked, `~` running/open, `✓` succeeded, `?` unknown.
2. Severity colors from theme: error/warning/success/accent/muted.
3. Compact cards for counts.
4. Clear footer help with key hints.
5. Responsive width and max height.
6. No line overflows; all rows `truncateToWidth(..., width)`.
7. Manual code blocks and tables rendered by `Markdown`.

### H. Persistence and transcript policy

1. Opening dashboard should not add noisy transcript messages by default.
2. Explicit “Export snapshot” action can call `pi.sendMessage({ customType: "pam-status-snapshot", display: true, details })`.
3. Optional `display: false` custom message for invisible durable UI analytics if we need it.
4. Dashboard UI state can be ephemeral; if persisted, use `pi.appendEntry()` sparingly.

### I. Accessibility/ergonomics

1. All actions keyboard reachable.
2. Avoid relying only on color; include glyphs/text.
3. Use `Focusable` and `CURSOR_MARKER` if we add embedded search input with IME support.
4. Support narrow terminal fallback.
5. `?` help available everywhere.
6. Make close keys obvious.

## MVP recommendation

Implement in phases. The MVP is dependency-free and uses only Pi-native TUI APIs.

### MVP scope — implement now

The agreed MVP is deliberately small and should not include rich browser/PDF rendering, live polling, full-text search, or broad object-action work.

Required commands and entry points:

- `/pam dashboard` opens a keyboard-driven overlay modal.
- `/pam manual` opens a keyboard-driven overlay modal for `docs/pam-user-manual.md`.
- Inside the dashboard, `m` closes the dashboard overlay and opens the manual overlay.

Required dashboard behavior:

- Add `src/ui/dashboardView.ts`.
- Use `ctx.ui.custom(..., { overlay: true })`.
- Single-column modal layout with tabs/sections:
  - Overview
  - Attention
  - Runs
  - Queue
  - Failures
  - Annotations
  - Manual entry point
- Keyboard:
  - `q` / `esc`: close
  - `r`: refresh snapshot
  - `tab` / `shift+tab`: cycle sections/tabs if implemented as tabs
  - `up` / `down`: move selection or scroll
  - `pageUp` / `pageDown`: page list/manual where relevant
  - `enter`: inspect/open selected object when a selected row has a PAM ref
  - `m`: transition to manual overlay
- Enter should reuse existing `openPamObjectInspector(...)` where a selected row has a ref.
- Remove `setWidget("pam-dashboard", ...)` from the `/pam dashboard` path.
- Opening dashboard should not emit visible transcript messages by default.
- Keep text fallback for headless/non-interactive contexts.

Required manual behavior:

- Add `src/ui/manualView.ts`.
- Use Pi’s native `Markdown` component with `getMarkdownTheme()`.
- Read and render `docs/pam-user-manual.md`.
- Wrap Markdown rendering in a small scrollable modal/pane.
- Keyboard:
  - `q` / `esc`: close when opened directly; back to dashboard when opened from dashboard
  - `up` / `down`: scroll line
  - `pageUp` / `pageDown`: scroll page
  - `home` / `end`: jump to top/bottom
- No Pandoc, Puppeteer, Chromium, screenshots, PDF export, or vendored `pi-markdown-preview` code.

Required transcript/UI policy:

- Footer/status updates from `refreshPamUi()` can remain.
- Quiet attention widget behavior can remain.
- `/pam dashboard` should no longer create a persistent `pam-dashboard` widget.
- `/pam dashboard` and `/pam manual` should not call `sendCustom(... display: true ...)` for routine opens.
- Headless fallback can still use `notify()` with concise text.

Required validation:

- Existing tests should continue to pass.
- Add/update tests if current selftests assert old dashboard widget/custom-message behavior.
- Manual pilotty check should verify:
  - quiet startup still has no dashboard widget;
  - `/pam dashboard` opens/closes an overlay;
  - `/pam manual` opens/closes a Markdown overlay;
  - headless/missing-UI path does not throw.

### Explicitly deferred

Do not implement these in the MVP unless separately requested:

- Manual/dashboard search.
- Live refresh/polling.
- Two-pane responsive layout.
- Browser-quality markdown preview.
- PDF export.
- Pandoc/Puppeteer/Chromium dependencies.
- `pi-markdown-preview` vendoring.
- Replay/approve/dispatch/cancel actions from the dashboard beyond opening existing inspectors.
- Persisted dashboard preferences.

### Phase 2: Object action integration

- From selected row, support timeline/topology/lineage/policy keys.
- Add command insertion/copy-to-editor actions.
- Add replay/approval actions only via existing `runPamObjectAction` confirmation paths.

### Phase 3: Dashboard live refresh and responsive layout

- Add a dashboard-only live refresh toggle (`l`) with interval state, non-overlapping refreshes, last-refresh status, and cleanup in `dispose()`.
- Add dashboard-only two-pane responsive layout for wide overlays; keep the existing single-column layout for narrow widths.
- Add selected-row details/preview in the right pane, with no extra dashboard actions beyond existing inspector opening unless separately requested.
- Preserve the modal transition contract: dashboard-launched manual closes the dashboard, opens the manual, and can return/back to a fresh dashboard overlay.

### Phase 4: Advanced manual/help UX

- Add context-sensitive manual recipes.
- Add manual section outline/search if requested.

## Implementation cautions

- Always check `ctx.hasUI` and `typeof ctx.ui.custom === "function"`.
- Do not let any rendered line exceed `width`.
- Use `tui.requestRender()` after state changes.
- Clean up timers/processes/nested overlays in `dispose()`.
- Avoid automatic transcript messages for dashboard opens.
- Use the existing PAM service context helpers so dashboard reads the same store/session branch as other `/pam` commands.
- Prefer existing object projection/inspector services over duplicating object logic.
- Tests should cover headless mode, interactive modal open/close, keyboard navigation, no widget pollution, and manual scroll/search.

## Concrete API snippet for the new command

```ts
async function handleDashboard(_args: unknown, ctx: any): Promise<void> {
  const serviceCtx = serviceContextForPi(ctx);
  const snapshot = await refreshPamUi(ctx);

  if (!ctx?.hasUI || typeof ctx?.ui?.custom !== "function") {
    notify(ctx, dashboardLines(snapshot).join("\n"), "info");
    return;
  }

  await openPamDashboardModal(pi, ctx, serviceCtx, snapshot);
}
```

## Concrete API snippet for modal component

```ts
await ctx.ui.custom<void>((tui, theme, keybindings, done) => {
  const component = new PamDashboardComponent({
    tui,
    theme,
    keybindings,
    done,
    snapshot,
    serviceCtx,
    openInspector: (ref) => openPamObjectInspector(pi, ctx, serviceCtx, ref),
  });
  return component;
}, {
  overlay: true,
  overlayOptions: {
    anchor: "center",
    width: "90%",
    minWidth: 72,
    maxHeight: "85%",
    margin: 1,
  },
});
```

## Bottom line

The right Pi primitive is `ctx.ui.custom()` in overlay mode. PAM already has most of the service/projection machinery needed; the main work is creating a proper dashboard component, changing `/pam dashboard` to open it instead of setting a widget, and adding a scrollable/searchable markdown manual component that can be reached from both `/pam manual` and the dashboard.
