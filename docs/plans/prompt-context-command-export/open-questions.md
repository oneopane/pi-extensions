# Open questions

## Blocking questions

None for starting implementation. The recommended v1 can proceed with conservative defaults:

- Prompt Workbench-owned implementation.
- Static Markdown export first.
- Static prompt-template command export second.
- Dynamic generated commands in `prompt:` namespace.
- No automatic generated-prompt submission.
- Private dynamic specs by default unless user chooses a public path.

## Non-blocking product questions

### 1. Default dynamic spec location

Should dynamic context command specs default to private project state or public project artifacts?

Options:

- Private default: `.pi/prompt-workbench/context-commands/<slug>.context-command.json`
- Public default: `docs/prompts/<slug>.context-command.json`
- Command-adjacent default: `commands/<slug>.context-command.json`

Recommendation: private default for v1, plus explicit `--scope public` or `--output` for commit-friendly specs.

### 2. Dynamic command namespace

Should generated dynamic commands default to `/prompt:<slug>` or direct `/<slug>`?

Recommendation: `/prompt:<slug>` in v1 to avoid collisions and align with existing Prompt Workbench recipe commands.

### 3. Direct submission option

Should dynamic generated commands ever offer “send now” behavior?

Recommendation: not in v1. Preview/insert/copy only. A later explicit approval setting could be considered, but it must not violate Prompt Workbench's preparation boundary.

### 4. Static command context inclusion

Should static `commands/<slug>.md` exports include context snapshots by default?

Recommendation: include file-slice/manual context when explicitly selected for export; exclude session-derived/sensitive content by default. Make the frontmatter privacy mode obvious.

### 5. Metadata encoding in Markdown artifacts

Should static Markdown artifacts store manifests in frontmatter, fenced JSON blocks, sidecar JSON files, or a combination?

Recommendation: frontmatter for compact metadata and a fenced/HTML-comment manifest block only when detailed provenance is requested. Avoid large frontmatter.

### 6. Dynamic file-slice selection UX

How should users choose file slices for dynamic export?

Options:

- command flags only,
- editor/manual form,
- future selected-text integration,
- reuse Prompt Workbench context picker.

Recommendation: start with flags/data passed by export path; add richer UI after core export works.

### 7. Relationship to Prompt Workbench recipes

Should context command exports eventually become a kind of Prompt Recipe?

Recommendation: no for v1. Recipes improve raw capture through a model; context commands preserve/rebuild a prepared prompt plus evidence. Keep schemas separate until convergence is proven.

### 8. Public search paths for dynamic specs

Should Prompt Workbench automatically scan `docs/prompts/` or `commands/` for dynamic specs?

Recommendation: avoid implicit broad scans in v1. Use dedicated search dirs and environment variable. Add public project paths only with explicit docs and diagnostics.

### 9. Static artifact update/idempotency

Should repeated exports update the same artifact idempotently or create suffixes?

Recommendation: fail on existing files by default, support `--overwrite`, and optionally support `--suffix-on-collision`.

### 10. Session-derived dynamic context

Should dynamic commands support “current session tail” as a dynamic source?

Recommendation: defer. Shared is headless; Prompt Workbench can own a future session-source spec that materializes to shared `session-snippet` at runtime.

## Technical questions to answer during implementation

1. Whether to extend `PromptWorkbenchExportFormat` directly or create a separate context export format type to avoid widening existing JSON-specific functions.
2. Whether dynamic command runner can reuse existing preview overlay directly or should have a smaller preview/insert/copy surface.
3. Whether source SHA calculation should be implemented in Prompt Workbench `statFile` services in v1 or left as `unchecked` when not cheap.
4. Whether generated command diagnostics should live under `/prompt:export doctor`, `/prompt:commands doctor`, or a new `/prompt:context-commands doctor` subcommand.
5. Whether compact export event manifests should be persisted as Pi `custom` entries in v1.
