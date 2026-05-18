# PAM Tool Call Box UI/UX Proposal

## 1. Current display model

Pi gives each tool two renderer hooks:

- `renderCall(args, theme, context)` — renders the call/header/arguments portion.
- `renderResult(result, options, theme, context)` — renders running/final result content.

`ctrl+o` toggles Pi’s global tool expansion state and flows into:

- `context.expanded`
- `options.expanded`

PAM currently uses generic renderers in `src/ui/renderers.ts` for most tools. Recent work changed expanded result views from raw `Details:` JSON to curated sections:

- `Outcome`
- `Durable refs`
- `Usage`
- `Activity`
- `Output`
- `Inspect`

### Current limitations

- Binary display only: collapsed vs expanded.
- Expansion is global, not per-tool.
- Most PAM tools use the same generic renderer.
- No interactive affordances inside tool boxes.
- No copy-friendly / audit-friendly variants.
- Activity is summarized, but not semantically grouped enough yet.
- Tool-specific user intent is underused; `pam_call_agent` and `pam_record_insight` should not look like the same class of event.
- Follow-up commands are text only, not actionable.
- Timing, cost, session, manifest, and continuation semantics could be surfaced more clearly.

---

# 2. Big categorized improvement list

## A. Information architecture

### 1. Tool family profiles

Group PAM tools by purpose:

- Agent invocation tools
- Background lifecycle tools
- Registry tools
- Governance/insight tools
- Artifact/reference tools
- Audit/debug tools
- Status/listing tools

**Benefit:** Users immediately understand what class of operation occurred.  
**Complexity:** Medium.  
**Location:** PAM extension renderer only.  
**Risk:** Needs mapping table maintenance.

---

### 2. Per-tool rendering profiles

Give important tools custom summaries instead of generic sections.

Examples:

- `pam_call_agent`: invocation/session/result profile
- `pam_spawn_agent`: background handle profile
- `pam_record_insight`: durable note/decision profile
- `pam_list_agents`: table profile
- `pam_run_parallel`: fanout profile

**Benefit:** Much clearer output.  
**Complexity:** Medium.  
**Location:** PAM extension renderer.  
**Risk:** More code paths/tests.

---

### 3. Separate “result answer” from “operational metadata”

For tools returning model output, show:

1. final response preview
2. durable metadata
3. inspect commands

Not metadata first.

**Benefit:** User sees the useful answer immediately.  
**Complexity:** Low-medium.  
**Location:** PAM extension renderer.  
**Risk:** Some operational users may prefer metadata first.

---

### 4. Section priority by tool type

For `pam_call_agent`:

1. Response
2. Outcome
3. Durable refs
4. Activity
5. Inspect

For `pam_status`:

1. Health counts
2. Attention
3. Queue/runs
4. Recent significant events

**Benefit:** Avoids one-size-fits-all layout.  
**Complexity:** Medium.  
**Location:** PAM extension renderer.  
**Risk:** More design decisions.

---

### 5. Semantic event grouping

Instead of raw activity type counts, group activity as:

- model stream
- tool calls
- durable events
- errors/warnings
- lifecycle
- ignored noise

**Benefit:** Makes activity understandable.  
**Complexity:** Medium.  
**Location:** PAM extension renderer.  
**Risk:** Classification drift as PAM evolves.

---

## B. Display modes beyond collapsed/expanded

### 6. Compact mode

One line only:

```text
✓ PAM Call scout · run=run_123 · inv=inv_456 · 14s
```

**Benefit:** Excellent for long sessions.  
**Complexity:** Low.  
**Location:** PAM extension if manually selected; Pi core if first-class mode.  
**Risk:** Hides context.

---

### 7. Normal mode

Current collapsed + one result line, maybe two lines max.

```text
PAM Call Agent scout task=“Review renderers…”
✓ complete · run=run_123 · invocation=inv_456 · response 1.8KB
```

**Benefit:** Good default.  
**Complexity:** Low.  
**Location:** PAM extension.  
**Risk:** Needs strict caps.

---

### 8. Expanded mode

Curated readable sections.

```text
Response:
  Inspected without modifying files...

Outcome:
  status: succeeded
  agent: scout
  backend: sdk

Durable references:
  run: run_123
  invocation: inv_456
  session: ~/.pi/...

Inspect with:
  pam_run_show runId=run_123
```

**Benefit:** Current direction.  
**Complexity:** Already partly implemented.  
**Location:** PAM extension.  
**Risk:** Can still get too long if caps are loose.

---

### 9. Debug mode

Show diagnostic details, still bounded:

```text
Debug:
  toolCallId: call_abc
  argsComplete: true
  executionStarted: true
  result keys: content, details
  activity types:
    message_update.text_delta: 402
    tool_execution_start: 3
```

**Benefit:** Useful for extension development.  
**Complexity:** Medium.  
**Location:** PAM extension possible with global mode state; Pi core better.  
**Risk:** Users may accidentally enable noisy mode.

---

### 10. Audit/forensic mode

Show provenance, hashes, manifest, replay eligibility, policy.

```text
Audit:
  manifest: inv_456.json
  prompt snapshot: sha256:...
  policy: repo-edit-no-shell
  replay: eligible
  session: ...
```

**Benefit:** Strong PAM differentiator.  
**Complexity:** Medium-high.  
**Location:** PAM extension if fields available; deeper support may need service calls/core.  
**Risk:** Too much info for everyday use.

---

### 11. Copy-friendly mode

Plain, stable, no color, markdown-ish:

```text
PAM Invocation Summary
- Agent: scout
- Status: succeeded
- Run: run_123
- Invocation: inv_456
- Manifest: ...
- Summary: ...
```

**Benefit:** Great for issues, PRs, debugging notes.  
**Complexity:** Medium.  
**Location:** PAM extension for rendering; Pi core for direct clipboard shortcut.  
**Risk:** Adds another mode to explain.

---

### 12. Focused “answer only” mode

For `pam_call_agent`, suppress operational metadata and show only final child agent response preview.

**Benefit:** Good when using agents as helpers.  
**Complexity:** Low-medium.  
**Location:** PAM extension.  
**Risk:** Hides durable refs unless discoverable.

---

## C. Interaction and shortcuts

### 13. Cycle tool display mode shortcut

Possible modes:

```text
compact → normal → expanded → debug → audit
```

**Benefit:** More flexible than binary `ctrl+o`.  
**Complexity:** Medium-high.  
**Location:** Best in Pi core. PAM could hack a global mode with `pi.registerShortcut`.  
**Risk:** Shortcut conflicts, discoverability.

---

### 14. Per-tool-row expansion

Expand only the selected/last tool call, not all tool boxes.

**Benefit:** Avoids huge scroll jumps.  
**Complexity:** High.  
**Location:** Pi core.  
**Risk:** Requires focus/selection model for tool boxes.

---

### 15. Section toggles

Inside expanded mode, allow toggling:

- output
- activity
- refs
- usage
- debug

**Benefit:** Progressive disclosure without multiple global modes.  
**Complexity:** High.  
**Location:** Pi core if interactive inside box; PAM-only if global settings.  
**Risk:** Interaction model complexity.

---

### 16. “Copy summary” shortcut

Copy current tool box summary to clipboard.

**Benefit:** Very useful for reports/debugging.  
**Complexity:** High if true clipboard; medium if render copy block.  
**Location:** Pi core ideal.  
**Risk:** Clipboard portability.

---

### 17. “Open inspect command” action

Make suggested commands actionable:

```text
Inspect with:
  [enter] pam_run_show runId=run_123
```

**Benefit:** Tool boxes become navigation hubs.  
**Complexity:** High.  
**Location:** Pi core.  
**Risk:** Needs command action API.

---

## D. Visual hierarchy

### 18. Status glyphs

Use consistent glyphs:

- `✓` succeeded
- `…` running
- `⏸` paused
- `✗` failed
- `⊘` cancelled
- `⚠` warning
- `◷` timeout

**Benefit:** Fast scanning.  
**Complexity:** Low.  
**Location:** PAM extension.  
**Risk:** Terminal/font variance.

---

### 19. Tool family badges

Examples:

```text
[agent] PAM Call scout
[bg] PAM Spawn worker
[gov] PAM Record Insight decision
[registry] PAM List Agents
```

**Benefit:** Clear operation category.  
**Complexity:** Low.  
**Location:** PAM extension.  
**Risk:** Slight visual clutter.

---

### 20. Aligned key/value columns

```text
Outcome:
  status       succeeded
  agent        scout
  backend      sdk
  duration     14.2s
```

**Benefit:** Easier reading.  
**Complexity:** Low-medium.  
**Location:** PAM extension.  
**Risk:** Narrow terminal wrapping.

---

### 21. Width-aware layouts

At wide widths, render compact tables. At narrow widths, render stacked fields.

**Benefit:** Better terminal ergonomics.  
**Complexity:** Medium.  
**Location:** PAM extension component render can use width.  
**Risk:** More testing needed.

---

### 22. Color semantics

Use theme tokens consistently:

- success for succeeded
- warning for partial/timeout
- error for failure
- muted for refs
- accent for command suggestions

**Benefit:** Faster comprehension.  
**Complexity:** Low.  
**Location:** PAM extension.  
**Risk:** Accessibility/theme contrast.

---

## E. Timing, cost, and usage

### 23. Duration summary

Show elapsed time if timestamps exist:

```text
Timing:
  started: 12:03:14
  duration: 18.4s
```

**Benefit:** Users understand latency.  
**Complexity:** Low-medium.  
**Location:** PAM extension if timestamps in details.  
**Risk:** Missing/inconsistent fields.

---

### 24. Token/cost rollup

```text
Usage:
  input: 12.4k
  output: 1.8k
  cost: $0.04
```

**Benefit:** Cost awareness.  
**Complexity:** Medium.  
**Location:** PAM extension.  
**Risk:** Provider differences.

---

### 25. Budget impact

For program/flow tools:

```text
Budget:
  calls: 4/20
  iterations: 2/10
  context read: 124KB/1MB
```

**Benefit:** Makes PAM budgets visible.  
**Complexity:** Medium.  
**Location:** PAM extension if details expose ledger.  
**Risk:** Needs consistent budget fields.

---

## F. Activity and noise filtering

### 26. Noise suppression summary

Instead of showing all stream deltas:

```text
Activity:
  742 events total
  688 stream deltas hidden
  3 tool calls
  3 tool results
  0 errors
```

**Benefit:** Avoids 7000-line boxes.  
**Complexity:** Low-medium.  
**Location:** PAM extension.  
**Risk:** Might hide useful anomalies.

---

### 27. Significant event timeline

Show only:

- tool started/ended
- invocation started/completed
- policy blocked
- output invalid
- retries
- timeout/cancel

**Benefit:** Operationally meaningful.  
**Complexity:** Medium.  
**Location:** PAM extension.  
**Risk:** Need event taxonomy.

---

### 28. Activity filters

Display modes:

```text
Activity filter: significant only
```

Other filters:

- none
- significant
- tools
- errors
- all counted
- forensic

**Benefit:** Customizable verbosity.  
**Complexity:** Medium-high.  
**Location:** PAM extension for global setting; Pi core for row interaction.  
**Risk:** UI complexity.

---

## G. Follow-up and navigation

### 29. Suggested next commands

Show context-aware commands:

```text
Next:
  pam_run_show runId=run_123
  pam_agent_status invocationId=inv_456
  pam_artifact action=link path=...
```

**Benefit:** Teaches workflow.  
**Complexity:** Low.  
**Location:** PAM extension.  
**Risk:** Suggestions may be noisy.

---

### 30. “Why this matters” hints

For governance tools:

```text
Recorded decision dec_123
Why it matters:
  This will be available to future PAM improvement workflows.
```

**Benefit:** Explains durable side effects.  
**Complexity:** Low.  
**Location:** PAM extension.  
**Risk:** Repetitive if overused.

---

### 31. Manifest/session links as first-class refs

Use canonical ref formatting:

```text
manifest: manifest:inv_456
session: session:sess_789
```

**Benefit:** Better alignment with object inspector.  
**Complexity:** Medium.  
**Location:** PAM extension.  
**Risk:** Requires consistent ref parser.

---

## H. Tool-specific recommendations

### `pam_call_agent`

Collapsed:

```text
✓ PAM Call scout · complete · inv=inv_456 · 18s · response 2.1KB
```

Expanded:

```text
Response:
  Inspected without modifying files...

Outcome:
  status: succeeded
  agent: scout
  target: new
  backend: sdk
  duration: 18.4s

Durable references:
  run: run_123
  task: task_234
  invocation: inv_456
  session: /...

Activity:
  events: 742 total
  stream deltas hidden: 688
  tool calls: 3
  errors: 0

Inspect with:
  pam_run_show runId=run_123
  pam_agent_status invocationId=inv_456
```

Recommendation: response-first expanded layout.

---

### `pam_spawn_agent`

Collapsed:

```text
… PAM Spawn worker · background=bg_123 · queued
```

Expanded should emphasize handle semantics:

```text
Background invocation:
  status: running
  backgroundId: bg_123
  invocation: inv_456

How to continue:
  pam_agent_status backgroundId=bg_123
  pam_await_agent backgroundId=bg_123
  pam_interrupt_agent backgroundId=bg_123 mode=soft
```

Recommendation: show lifecycle controls prominently.

---

### `pam_agent_status`

Collapsed:

```text
✓ PAM Status bg_123 · running · 42s elapsed
```

Expanded:

```text
Status:
  background: bg_123
  invocation: inv_456
  state: running
  runner: daemon/live

Progress:
  last event: tool_execution_start read
  final response: not available yet

Controls:
  await: pam_await_agent backgroundId=bg_123
  interrupt: pam_interrupt_agent backgroundId=bg_123 mode=soft
```

Recommendation: status should be action-oriented.

---

### `pam_record_insight`

Collapsed:

```text
✓ PAM Insight decision · dec_123 · topic=tool-ui
```

Expanded:

```text
Recorded insight:
  kind: decision
  id: dec_123
  topic: tool-ui
  severity: info

Text:
  Tool boxes should use curated summaries instead of raw event dumps.

Stored for:
  PAM self-improvement
  protocol/audit review
```

Recommendation: avoid generic refs; explain durable memory impact.

---

### `pam_list_agents`

Collapsed:

```text
✓ PAM Agents · 7 sessions · 2 active · 1 missing binding
```

Expanded table:

```text
Agent sessions:
  id          status     session
  scout       idle       ~/.pi/...
  worker      running    ~/.pi/...
  reviewer    missing    no binding

Summary:
  total: 7
  active: 2
  missing bindings: 1
```

Recommendation: table/profile renderer.

---

### `pam_run_typed`

Collapsed:

```text
✓ PAM Run Typed repo-summarizer · succeeded · output valid
```

Expanded:

```text
Typed run:
  agent: repo-summarizer
  input: schema valid
  output: schema valid
  structured output: captured

Output preview:
  { summary: "...", files: 12 }

Durable references:
  invocation: inv_...
  manifest: ...
```

Recommendation: foreground schema validation status.

---

### `pam_run_parallel`

Collapsed:

```text
✓ PAM Parallel · 5 tasks · 4 succeeded · 1 failed
```

Expanded:

```text
Parallel run:
  total: 5
  succeeded: 4
  failed: 1
  max concurrency: 3

Children:
  ✓ scout-ui      inv_1
  ✓ scout-tests   inv_2
  ✗ scout-risk    inv_3 output_invalid

Inspect failed:
  pam_agent_status invocationId=inv_3
```

Recommendation: fanout table + failures first.

---

# 3. Concrete display modes

| Mode | Purpose | Content |
|---|---|---|
| Compact | Scan long sessions | one line |
| Normal | Default readability | call + concise result |
| Expanded | Human operational summary | curated sections |
| Debug | Developer troubleshooting | renderer context, result shape, event counts |
| Audit/forensic | Provenance/replay/policy | manifest, hashes, session, policy |
| Copy-friendly | Share in issue/PR | plain markdown summary |

Backward compatibility:

- Keep `ctrl+o` mapped to current expanded behavior.
- Add future mode cycling separately if desired.
- If Pi core does not support modes, PAM can simulate global mode with an extension-level variable and shortcut.

---

# 4. Example mockups

## Collapsed `pam_call_agent`

```text
PAM Call Agent agent=scout target=new timeoutMs=600000
✓ PAM complete · runId=run_123 · taskId=task_234 · invocationId=inv_456
```

## Expanded `pam_call_agent`

```text
PAM Call Agent (expanded · call_abc)
Status: completed · args complete
Arguments:
  agent: scout
  target: new
  cwd: /Users/oneopane/.pi/agent/extensions/pam
  task: Scout current PAM tool rendering changes...

✓ PAM complete · runId=run_123 · taskId=task_234 · invocationId=inv_456

Response:
  Scouted src/ui/renderers.ts and test/renderers.test.ts.
  Expanded PAM tool result boxes avoid raw Details JSON.
  ...

Outcome:
  status: succeeded
  agent: scout
  target: new
  backend: sdk

Durable references:
  run: run_123
  task: task_234
  invocation: inv_456
  session: /Users/...

Activity:
  events: 742 total
  message_update.text_delta: 402
  message_update.thinking_delta: 286
  tool_execution_start: 3
  tool_execution_end: 3
  significant: tool_execution_start · tool=read

Inspect with:
  pam_run_show runId=run_123
  pam_agent_status invocationId=inv_456
```

## Collapsed `pam_record_insight`

```text
PAM Record Insight kind=decision topic=tool-ui
✓ PAM complete · insight=dec_123
```

## Expanded `pam_record_insight`

```text
✓ PAM complete · decision=dec_123

Recorded insight:
  kind: decision
  topic: tool-ui
  id: dec_123

Text:
  Expanded tool boxes should show curated operational summaries,
  not raw event dumps.

Inspect with:
  pam inspect insight:dec_123
```

---

# 5. Priority table

| Idea | Impact | Complexity | Location |
|---|---:|---:|---|
| Per-tool profiles for top PAM tools | High | Medium | PAM extension |
| Rename/copy polish: `Durable refs` → `Durable references`, `Inspect` → `Inspect with` | Medium | Low | PAM extension |
| Response-first layout for `pam_call_agent` | High | Low | PAM extension |
| Activity noise suppression counts | High | Low-Med | PAM extension |
| Duration/timing summary | High | Medium | PAM extension |
| Tool family badges | Medium | Low | PAM extension |
| Fanout table for `pam_run_parallel` | High | Medium | PAM extension |
| Background controls for spawn/status | High | Medium | PAM extension |
| Structured-output status for `pam_run_typed` | High | Medium | PAM extension |
| Copy-friendly mode | Medium | Medium-High | PAM + Pi core ideally |
| Debug mode | Medium | Medium | PAM possible, Pi core better |
| Audit/forensic mode | High | High | PAM + services |
| Per-row expansion | High | High | Pi core |
| Click/actionable inspect commands | High | High | Pi core |
| Section-level toggles | Medium | High | Pi core |
| Mode cycling shortcut | Medium | Medium | PAM possible, Pi core better |

---

# 6. Prioritized roadmap

## Quick wins

1. Copy polish:
   - `Durable refs:` → `Durable references:`
   - `Inspect:` → `Inspect with:`
   - normalize `complete` / `completed`
2. Add tool family badges.
3. Make `pam_call_agent` expanded view response-first.
4. Add duration if timestamps are available.
5. Add per-tool profile map for:
   - `pam_call_agent`
   - `pam_spawn_agent`
   - `pam_agent_status`
   - `pam_record_insight`
   - `pam_run_parallel`
6. Strengthen tests for bounded output and activity filtering.

## Medium changes

1. Build profile-specific render helpers.
2. Add semantic activity classifier.
3. Add tables for list/parallel/status tools.
4. Add usage/cost summaries.
5. Add copy-friendly text rendering mode via PAM global setting.
6. Add debug mode controlled by PAM extension shortcut or setting.
7. Add audit-oriented sections for manifests, policies, replay eligibility.

## Bigger Pi-core feature ideas

1. Multiple first-class tool display modes beyond boolean expanded.
2. Per-tool-row expansion/focus.
3. Actionable command links inside tool boxes.
4. Copy current tool summary shortcut.
5. Section-level folding/toggles.
6. Tool box search/filter.
7. Built-in renderer support for structured summaries, tables, badges, and command actions.

Overall recommendation: keep `ctrl+o` as “expanded curated summary,” then add PAM-specific profiles before asking Pi core for deeper interaction features.
## Ranked improvement sets

Think of this as one ordered backlog, partitioned by implementation threshold.

---

# Set 1 — Baseline polish / immediate PAM renderer improvements

**Threshold:** low complexity, high clarity, PAM-extension-only.

These should be done first because they improve the existing `ctrl+o` model without changing interaction patterns.

1. Rename copy:
   - `Durable refs:` → `Durable references:`
   - `Inspect:` → `Inspect with:`
   - standardize `complete` / `completed`
2. Add consistent status glyphs:
   - `✓`, `…`, `✗`, `⚠`, `⊘`, `⏸`
3. Add tool family badges:
   - `[agent]`, `[bg]`, `[registry]`, `[gov]`, `[audit]`
4. Make `pam_call_agent` response-first in expanded mode.
5. Tighten output/argument caps.
6. Improve activity summary wording:
   - “stream deltas hidden”
   - “significant events”
7. Add bounded duration/timing if timestamps are available.
8. Add better collapsed summaries:
   - status + primary durable ID + short target.
9. Add “Inspect with:” follow-up command suggestions.
10. Add tests for:
   - noisy activities
   - long args
   - long output
   - error state
   - partial/running state

**Result:** current UI becomes much more readable with minimal risk.

---

# Set 2 — Tool-specific PAM profiles

**Threshold:** medium complexity, still PAM-extension-only.

This is where PAM stops using a mostly generic renderer and starts rendering tools according to intent.

11. Add profile map by tool type.
12. Custom profile for `pam_call_agent`.
13. Custom profile for `pam_spawn_agent`.
14. Custom profile for `pam_agent_status`.
15. Custom profile for `pam_record_insight`.
16. Custom profile for `pam_list_agents`.
17. Custom profile for `pam_run_typed`.
18. Custom profile for `pam_run_parallel`.
19. Fanout/child table for parallel runs.
20. Background lifecycle/control section for spawn/status:
   - await
   - status
   - interrupt
21. Structured-output/schema validation section for typed runs.
22. Governance/memory explanation section for recorded insights.
23. List/table renderers for agent/session/registry listing tools.
24. Semantic activity classifier:
   - lifecycle
   - stream
   - tool
   - error
   - policy
   - durable event
25. Usage/cost/budget rollups where available.

**Result:** PAM tools become self-explanatory and task-specific.

---

# Set 3 — Additional display modes inside PAM

**Threshold:** medium/high complexity, may be PAM-only with extension state, but cleaner with light Pi support.

This goes beyond collapsed/expanded while remaining mostly feasible without deep Pi changes.

26. Add PAM global display profile:
   - compact
   - normal
   - expanded
   - debug
   - audit
   - copy-friendly
27. Add `/pam ui mode` or similar command.
28. Add optional PAM shortcut to cycle display mode.
29. Add debug mode:
   - renderer context
   - result shape
   - event type counts
   - hidden/noisy event counts
30. Add audit/forensic mode:
   - manifest
   - policy
   - replay eligibility
   - prompt snapshot refs
   - session refs
31. Add copy-friendly markdown summary mode.
32. Add “answer only” profile for agent calls.
33. Add configurable activity filter:
   - significant only
   - errors only
   - tools only
   - all counted
34. Add width-aware rendering:
   - table at wide widths
   - stacked fields at narrow widths
35. Add stronger visual hierarchy:
   - aligned columns
   - grouped sections
   - muted refs
   - colored severity

**Result:** PAM gets a richer UI vocabulary while keeping `ctrl+o` backward compatible.

---

# Set 4 — Pi-core interaction features

**Threshold:** larger changes requiring Pi core support.

These are powerful but should come after the PAM renderer model stabilizes.

36. Multiple first-class tool display modes in Pi core, not just boolean expanded.
37. Per-tool-row expansion instead of global expansion only.
38. Focus/select a tool box.
39. Section-level folding:
   - Output
   - Activity
   - Refs
   - Debug
40. Actionable command links inside tool boxes.
41. “Copy current tool summary” shortcut.
42. Export selected tool summary to markdown/JSON.
43. Tool box search/filter.
44. Click/keyboard-open manifest/session/run refs.
45. Built-in table/badge/summary components for tool renderers.
46. Per-tool persistent UI state.
47. User-configurable renderer verbosity per tool family.
48. Native audit/forensic view support.

**Result:** Pi itself becomes a richer inspection/navigation surface for tools.

---

## Recommended threshold choices

If we choose 4 thresholds:

| Set | Scope | Should do when |
|---|---|---|
| Set 1 | polish current renderer | now |
| Set 2 | tool-specific PAM profiles | next implementation pass |
| Set 3 | PAM display modes | after profiles feel right |
| Set 4 | Pi-core UX features | after validating demand |

My recommendation: implement Sets 1–2 before touching Pi core. Then use real usage to decide which Set 3/4 ideas deserve first-class support.
