# Legacy Code Inventory

## Summary
- total candidates: 28
- high-confidence legacy: 3
- cleaned up: 2
- needs human verification: 17
- likely intentional/current: 6

This inventory is intentionally over-inclusive. A candidate being listed here does not mean it should be removed. Aliases, migration paths, generated snapshots, and compatibility wrappers may be intentional public contracts.

## Candidates

### LC-001: Markdown Pi-native agent definition importer
- Status: `cleaned up`
- Location(s):
  - removed: `packages/pam/src/agentDefinitions.ts`
  - updated: `packages/pam/src/services/agents.ts`
  - updated: `packages/pam/src/cli.ts`
  - updated: `packages/pam/src/selftest.ts`
  - historical decision evidence: `docs/plans/persistent-agent-mesh-audit-learning/logs/self-improvement.jsonl:16`
- Category:
  - removed migration importer / compatibility adapter
- Evidence:
  - Markdown `.md` agent discovery/import was removed from the runtime service layer.
  - The CLI no longer exposes `agent import` / `agent:import` for Markdown agent snapshots.
  - Selftest no longer exercises nearest `.pi/agents/*.md` discovery.
  - `Do not include Markdown agent compatibility in the revised PAM SDK design. Agents should be TypeScript/typed definitions only in the new design.`
- Why it was legacy:
  - The removed source explicitly marked this as COMPAT/LEGACY and said typed registry/revision storage is the current path.
- Current risk:
  - Existing users with Markdown agent files must migrate to typed TypeScript definitions or create durable records explicitly; there is no automatic Markdown import path.
- Suggested disposition:
  - done; if a migration path is still needed, add a separate one-shot converter rather than restoring runtime Markdown discovery.

### LC-002: Colon-form CLI command aliases
- Status: `suspected legacy`
- Location(s):
  - `packages/pam/src/cli.ts:25`
- Category:
  - CLI alias / command alias
- Evidence:
  - `const aliases: Record<string, string> = { "agent:create": "agent create", "agent:enable": "agent enable", ... "artifact:link": "artifact link" }`
- Why it looks legacy:
  - The CLI normalizes old colon command forms into space-separated canonical commands.
- Current risk:
  - Broad hidden CLI surface; help text may not make compatibility aliases obvious.
- Suggested disposition:
  - document if still supported; otherwise deprecate with warnings before removal.

### LC-003: Slash-command alias matrix
- Status: `suspected legacy`
- Location(s):
  - `packages/pam/src/ui/commandMetadata.ts:12`
  - `packages/pam/src/ui/commandMetadata.ts:25`
  - `packages/pam/src/ui/commandMetadata.ts:27`
  - `packages/pam/src/ui/commandMetadata.ts:35`
  - `packages/pam/src/ui/commandMetadata.ts:37`
  - `packages/pam/src/ui/commandMetadata.ts:58`
  - `packages/pam/src/ui/commandMetadata.ts:106`
- Category:
  - command alias
- Evidence:
  - `aliases?: string[];`
  - `aliases: ["/pam explain-policy <ref>", "/pam:policy:explain"]`
  - `aliases: ["/pam:run", "/pam program run <id>", "/pam monitor <id>"]`
  - `aliases: ["/pam reg ...", "/pam agents", "/pam policies", "/pam:reg:reload"]`
  - `return value.trim().replace(/^\/pam:?\s*/, "").replace(/^pam:/, "").replace(/:/g, " ")...`
- Why it looks legacy:
  - Many command names and colon-style variants are preserved as aliases around a newer canonical command taxonomy.
- Current risk:
  - Confusing public command surface; aliases can fossilize older UX names.
- Suggested disposition:
  - keep if public compatibility is required; otherwise document canonical commands and phase out noisy aliases.

### LC-004: Object-ref short aliases
- Status: `likely intentional`
- Location(s):
  - `packages/pam/src/core/objects/ref.ts:25`
  - `packages/pam/test/object-ref.test.ts:25`
  - `packages/pam/docs/pam-user-manual.md:561`
- Category:
  - schema alias / ref alias
- Evidence:
  - `const REF_ALIASES: Record<string, PamObjectType> = { r: "run", ... attn: "attentionItem", pr: "programRun", nr: "nodeRun", ... }`
  - `Use refs like run:<id>, i:<id>, manifest:<id>. Check /pam browse <type>.`
- Why it looks legacy:
  - Short aliases preserve alternate ref forms and lowercased variants.
- Current risk:
  - Alias breadth may make ref parsing behavior surprising.
- Suggested disposition:
  - keep if documented as current UX; verify whether every alias should remain public.

### LC-005: Removed PAM-specific Improvement Kit wrapper
- Status: `cleaned up`
- Location(s):
  - removed: PAM-specific governance tool registration file
  - updated: `packages/pam/index.ts`
  - updated: `packages/pam/src/services/feedback.ts`
  - updated: PAM docs, resources, prompts, and renderer tests
- Category:
  - removed compatibility adapter / stale tool surface
- Evidence:
  - PAM no longer registers a PAM-specific model-facing feedback wrapper.
  - PAM resources now direct agents to the canonical `feedback_record` tool with `domain=pam` where model-facing feedback capture is needed.
- Why it was legacy:
  - The removed tool duplicated the generic Improvement Kit feedback API.
- Current risk:
  - Existing prompts or agents that referenced the removed PAM-specific tool must use `feedback_record` instead.
- Suggested disposition:
  - done; do not reintroduce a PAM-specific model tool for feedback capture unless a new product requirement justifies a separate surface.

### LC-006: PAM session search wrapper over Improvement Kit
- Status: `suspected legacy`
- Location(s):
  - `packages/pam/src/session-search.ts:1`
  - `packages/pam/src/session-search.ts:7`
  - `packages/pam/src/session-search.ts:27`
  - `packages/pam/test/session-search.test.ts:25`
  - `packages/pam/test/session-search.test.ts:35`
  - `docs/plans/pam-session-search-subsystem/README.md:7`
  - `docs/plans/pam-session-search-subsystem/README.md:21`
- Category:
  - compatibility wrapper / env var fallback
- Evidence:
  - `} from "@oneopane/shared/improvement";`
  - `export { clampInt, projectSessionEvent, redactSessionSnippet, sessionSearchTerms } from "@oneopane/shared/improvement";`
  - `return String(process.env.PAM_SESSION_ROOTS ?? "").split(":").filter(Boolean);`
  - `test("PAM session-search module delegates to Improvement Kit implementation"...`
  - `test("registered PAM session tools remain compatibility wrappers"...`
  - `Replace unsafe/direct reliance on pam_find_sessions...`
  - `The legacy pam_find_sessions tool is removed from the default active tool surface...`
- Why it looks legacy:
  - PAM keeps a shim module/tool surface while implementation lives in shared Improvement Kit search.
- Current risk:
  - Duplicate env/config and API entrypoints may confuse current ownership.
- Suggested disposition:
  - likely keep short term; ask human whether PAM-specific wrappers are still needed after `pam_find_sessions` removal.

### LC-007: JSON store to SQLite migration CLI and importer
- Status: `likely intentional/current`
- Location(s):
  - `packages/pam/src/cli.ts:60`
  - `packages/pam/src/core/storage/sqliteMigration.ts:95`
  - `packages/pam/src/core/storage/sqliteMigration.ts:109`
  - `packages/pam/src/core/storage/sqliteMigration.ts:120`
  - `packages/pam/src/core/storage/sqliteMigration.ts:147`
  - `packages/pam/src/core/storage/sqliteMigration.ts:160`
  - `packages/pam/test/store.test.ts:104`
  - `packages/pam/docs/plans/sqlite-backend-plan.md:482`
- Category:
  - migration importer
- Evidence:
  - `"sqlite migrate": args => migrateJsonStoreToSqlite(...)`
  - `export async function migrateJsonStoreToSqlite(options: SqliteMigrationOptions = {})`
  - `const events = await readEvents(json.eventsPath, sourceStats, warnings);`
  - `const manifests = await readdir(json.invocationManifestsDir)...`
  - `const promptSnapshots = await readdir(json.promptSnapshotsDir)...`
  - `test("sqlite migration imports json state snapshot and event log"...`
  - `Added migrateJsonStoreToSqlite() in src/core/storage/sqliteMigration.ts.`
- Why it looks legacy:
  - It imports old JSON store artifacts into the newer SQLite backend and preserves raw records for audit/replay.
- Current risk:
  - Can become stale once SQLite becomes default; deleting too early would strand old stores.
- Suggested disposition:
  - keep while JSON stores exist; document support window and owner.

### LC-008: SQLite raw JSON compatibility snapshot
- Status: `likely intentional/current`
- Location(s):
  - `packages/pam/src/core/storage/sqliteBackend.ts:88`
  - `packages/pam/src/core/storage/sqliteBackend.ts:123`
  - `packages/pam/src/core/storage/sqliteBackend.ts:149`
  - `packages/pam/docs/plans/sqlite-backend-plan.md:141`
  - `packages/pam/docs/plans/sqlite-backend-plan.md:320`
- Category:
  - fallback behavior / schema evolution compatibility
- Evidence:
  - `create table if not exists state_snapshots (id integer primary key check (id = 1), raw_json text not null, updated_at text not null);`
  - `return normalizeState(row ? JSON.parse(row.raw_json) : emptyMeshState());`
  - `insert or replace into state_snapshots(id, raw_json, updated_at) values (1, ?, ?)`
  - `categories that are not yet first-class SQLite tables remain available through the canonical state_snapshots.raw_json compatibility snapshot`
- Why it looks legacy:
  - SQLite stores full old-ish state JSON alongside indexed projections to preserve fields not promoted to tables.
- Current risk:
  - Can hide unmodeled state and delay schema discipline.
- Suggested disposition:
  - keep for schema evolution; periodically audit which fields still only live in raw JSON.

### LC-009: `importJsonStoreIfEmpty` bridge helper
- Status: `suspected legacy`
- Location(s):
  - `packages/pam/src/core/storage/sqliteBackend.ts:234`
  - `packages/pam/docs/plans/sqlite-backend-plan.md:474`
- Category:
  - migration importer / fallback behavior
- Evidence:
  - `async importJsonStoreIfEmpty(statePath = join(..., "state.json")): Promise<boolean>`
  - `if (hasRows) return false;`
  - `await this.saveState(normalizeState(JSON.parse(text)));`
  - `Added an optional importJsonStoreIfEmpty() helper as a small bridge toward Phase 4 migration tooling.`
- Why it looks legacy:
  - It opportunistically imports a JSON state file into an empty SQLite backend.
- Current risk:
  - Silent bridge behavior may mask explicit migration boundaries if called automatically.
- Suggested disposition:
  - verify call sites; keep only behind explicit migration path.

### LC-010: Detached executor fallback and daemon env aliases
- Status: `needs verification`
- Location(s):
  - `packages/pam/src/core/executor/daemonClient.ts:63`
  - `packages/pam/src/core/executor/daemonClient.ts:67`
  - `packages/pam/src/core/executor/daemonRecovery.ts:28`
  - `packages/pam/docs/durable-behaviors.md:101`
  - `packages/pam/docs/plans/agent_concurrency.md:573`
  - `packages/pam/test/daemon-client.test.ts:7`
- Category:
  - fallback behavior / env var alias / compatibility adapter
- Evidence:
  - `return env.PAM_DAEMON_ENDPOINT || env.PAM_EXECUTOR_DAEMON_ENDPOINT;`
  - `return env.PAM_EXECUTOR === "detached" || env.PAM_EXECUTOR === "local" || env.PAM_EXECUTOR === "off";`
  - `PAM_DAEMON_RECOVERY_STALE_MS ?? process.env.PAM_BACKGROUND_RECONCILE_STALE_MS ?? "30000"`
  - `set PAM_EXECUTOR=detached (or local/off) to use the detached compatibility runner.`
  - `detached fallback remains compatibility/testing behavior.`
- Why it looks legacy:
  - Detached/local/off modes and old reconciliation env vars preserve non-daemon behavior.
- Current risk:
  - Compatibility runner may remain the default in some environments; env aliasing can obscure intended executor policy.
- Suggested disposition:
  - ask human whether detached fallback is a supported product path or test/dev-only path.

### LC-011: Legacy task rendering in Flow SDK
- Status: `needs verification`
- Location(s):
  - `packages/pam/src/flow.ts:59`
  - `packages/pam/src/flow.ts:424`
  - `packages/pam/src/flow.ts:441`
- Category:
  - fallback behavior / compatibility adapter
- Evidence:
  - `function renderLegacyTask(input: unknown): string { return typeof input === "string" ? input : JSON.stringify(input, null, 2); }`
  - `let task = renderLegacyTask(input);`
- Why it looks legacy:
  - The function name explicitly labels string/JSON task rendering as legacy while typed agent input is the newer path.
- Current risk:
  - Untyped JSON-to-task string path can bypass typed input semantics or make behavior depend on stringification.
- Suggested disposition:
  - verify public API expectations for `flow.call(agent, input)`; document or rename if intentional.

### LC-012: Assistant JSON structured-output fallback
- Status: `needs verification`
- Location(s):
  - `packages/pam/src/structuredOutput.ts:70`
  - `packages/pam/src/structuredOutput.ts:74`
  - `packages/pam/test/structured-output.test.ts:102`
- Category:
  - fallback behavior / old behavior preservation
- Evidence:
  - `if (!payloads.length) { const assistantPayload = parseAssistantJson(capture?.assistantText); ... }`
  - `captureMethod: "assistant_text_fallback"`
  - `Model did not call pam_final_output; accepted final assistant JSON after schema validation.`
  - `test("missing final tool accepts schema-valid assistant JSON fallback"...`
- Why it looks legacy:
  - It preserves old assistant-text JSON behavior when the new final-output tool is not called.
- Current risk:
  - Hidden broad fallback may weaken enforcement of the final structured-output tool contract.
- Suggested disposition:
  - ask human whether this should remain runtime behavior, become debug-only, or emit stronger warning/deprecation telemetry.

### LC-013: Old manifests remain inspectable but non-replayable
- Status: `high-confidence legacy`
- Location(s):
  - `packages/pam/test/manifest-projection.test.ts:28`
  - `packages/pam/test/manifest-projection.test.ts:80`
  - `packages/pam/test/actions.test.ts:80`
- Category:
  - test-only old behavior / stale fixture
- Evidence:
  - `async function createLegacyManifest(store: MeshStore)`
  - `invocationId: "inv-legacy"`
  - `policyId: "legacy-policy"`
  - `test("old manifests remain inspectable and explain disabled replay"...`
  - `test("old manifests disable replay with a reason"...`
- Why it looks legacy:
  - Tests explicitly preserve behavior for manifests that predate replay input support.
- Current risk:
  - Maintains old manifest projection code paths; deleting would break inspection of old runs.
- Suggested disposition:
  - likely keep until old manifest support is no longer needed; document support guarantee.

### LC-014: Project-local `.lifeos/agent-mesh` legacy store support
- Status: `high-confidence legacy`
- Location(s):
  - `packages/pam/docs/global-store-migration.md:15`
  - `packages/pam/docs/global-store-migration.md:24`
  - `packages/pam/docs/global-store-migration.md:36`
- Category:
  - migration path / old env var behavior / docs-only
- Evidence:
  - `Project-local .lifeos/agent-mesh directories are legacy stores.`
  - `They may still be opened explicitly by CLI/tests with --store <path> or by setting PAM_STORE_DIR`
  - `Add an explicit pam migrate-store --from .lifeos/agent-mesh --to ~/.pi/agent/pam command.`
- Why it looks legacy:
  - Docs explicitly identify old project-local stores as legacy and list open migration work.
- Current risk:
  - Docs describe migration TODOs that may be stale or unimplemented; operators may keep using legacy stores.
- Suggested disposition:
  - ask human whether migration command is still planned; document current support status.

### LC-015: Durable behavior compatibility with legacy Mesh/state and flow graph snapshots
- Status: `needs verification`
- Location(s):
  - `packages/pam/docs/durable-behaviors.md:115`
  - `packages/pam/docs/durable-behaviors.md:117`
  - `packages/pam/docs/durable-behaviors.md:118`
- Category:
  - migration path / docs-only / old artifact type
- Evidence:
  - `Existing userspace agents, policies, composite examples, service barrels, SDK barrels, and /pam command names remain compatible.`
  - `keep legacy Mesh/state behavior at public boundaries;`
  - `add durable ProgramRun/NodeRun events alongside legacy flow graph snapshots where compatibility requires both;`
- Why it looks legacy:
  - Documentation states both durable execution events and legacy Mesh/flow graph snapshots are maintained during migration.
- Current risk:
  - Dual source-of-truth behavior can create projection inconsistencies.
- Suggested disposition:
  - verify which flow graph snapshots remain required; create cleanup criteria before removing.

### LC-016: Shared form JSON-editor fallback and Zod compatibility path
- Status: `needs verification`
- Location(s):
  - `packages/shared/src/forms/zodCompat.ts:117`
  - `packages/shared/src/forms/widgets.ts:11`
  - `packages/shared/src/forms/widgets.ts:17`
  - `docs/plans/zod-forms-system-design.md:105`
  - `docs/plans/zod-forms-system-design.md:136`
  - `docs/plans/zod-forms-system-design.md:182`
- Category:
  - fallback behavior / schema compatibility / deprecated field
- Evidence:
  - `export function zodSchemaUsesJsonFallback(schema: unknown): boolean`
  - `Stable fallback for all schemas.`
  - `mode=form currently falls back to JSON editor.`
  - `treat JSON-schema-named helpers as compatibility APIs.`
  - `Legacy compatibility. Deprecated in favor of noUiBehavior.`
  - `Legacy JSON-schema-like support exists to keep current callers working, not as the long-term design center.`
- Why it looks legacy:
  - Current source preserves JSON editor fallback while docs call JSON-schema-oriented helpers compatibility APIs.
- Current risk:
  - Compatibility naming and fallback behavior may become the de facto API, delaying Zod-native form work.
- Suggested disposition:
  - keep as current fallback; ask human whether JSON-schema helper names should be deprecated in code/docs.

### LC-017: Shared package README says package is intentionally empty
- Status: `suspected legacy`
- Location(s):
  - `packages/shared/README.md:5`
- Category:
  - docs-only / stale docs
- Evidence:
  - `This package is intentionally empty at the initial repository copy stage. Future migration work can extract shared Improvement Kit logic...`
- Why it looks legacy:
  - The package now contains forms, Improvement Kit, prompt, storage, and toolbox modules; the README appears stale.
- Current risk:
  - Stale documentation misleads maintainers about package ownership and maturity.
- Suggested disposition:
  - update docs.

### LC-018: Persisted generated learning proposal artifacts with compatibility temp paths
- Status: `needs verification`
- Location(s):
  - `packages/pam/docs/plans/persistent-agent-mesh-audit-learning/artifacts/prop-a7593156-5944-4d4a-9917-bc0b9f22a9c4.json:2`
  - `packages/pam/docs/plans/persistent-agent-mesh-audit-learning/artifacts/prop-a7593156-5944-4d4a-9917-bc0b9f22a9c4.json:9`
- Category:
  - stale resource / generated snapshot
- Evidence:
  - `"schemaVersion": "0.1.0"`
  - `"artifactType": "learningProposal"`
  - `"workingDirectory": "/var/.../pam-improvement-kit-compat-lGXKhw"`
- Why it looks legacy:
  - Generated docs artifacts preserve old schema version and temp compatibility workdirs.
- Current risk:
  - Snapshot/resource noise; may be mistaken for current product state or fixtures.
- Suggested disposition:
  - ask human whether these artifacts are required as audit evidence; if retained, document as historical generated artifacts.


### LC-019: Prompt Workbench legacy recipe schema alias
- Status: `suspected legacy`
- Location(s):
  - `packages/prompt-workbench/test/recipe-loader.test.ts:175`
  - `packages/prompt-workbench/test/recipe-loader.test.ts:178`
  - `packages/prompt-workbench/test/recipe-loader.test.ts:188`
- Category:
  - schema alias / test-only old behavior
- Evidence:
  - `test("propagates legacy schema warnings while loading normalized recipes"...`
  - `schemaVersion: "prompt-workbench.recipe.v1"`
  - `expect(result.recipes.get("legacy")?.recipe.schemaVersion).toBe("prompt.recipe.v1");`
- Why it looks legacy:
  - Tests ensure the old Prompt Workbench recipe schema identifier still normalizes to the shared `prompt.recipe.v1` schema with warnings.
- Current risk:
  - Old schema aliases may remain accepted longer than intended.
- Suggested disposition:
  - keep if users have existing recipe files; document warning/removal policy.

### LC-020: Prompt Workbench legacy raw parser fallback
- Status: `high-confidence legacy`
- Location(s):
  - `packages/prompt-workbench/test/parser.test.ts:31`
  - `packages/prompt-workbench/test/parser.test.ts:37`
- Category:
  - fallback behavior / test-only old behavior
- Evidence:
  - `test("legacy parser falls back to raw trimmed text when improved_prompt is absent"...`
  - `test("strict parser rejects missing improved_prompt instead of silently accepting raw text"...`
- Why it looks legacy:
  - The codebase keeps a permissive legacy parser while also testing a stricter replacement path.
- Current risk:
  - Old raw-text output format can still flow through non-strict parsing paths.
- Suggested disposition:
  - ask human which call sites still need legacy parser behavior; prefer strict parser for new flows.

### LC-021: Prompt Workbench Markdown template compatibility path
- Status: `suspected legacy`
- Location(s):
  - `packages/prompt-workbench/README.md:89`
  - `packages/prompt-workbench/README.md:91`
  - `packages/prompt-workbench/README.md:95`
- Category:
  - docs-only / migration path / compatibility adapter
- Evidence:
  - `p changes prompt shape when legacy templates are available`
  - `t changes prompt shape when legacy templates are available`
  - `The old Markdown template parser/loader remains only as a compatibility path for user/project templates while recipes become the primary architecture.`
- Why it looks legacy:
  - Docs state recipes are primary and Markdown templates remain only for user/project compatibility.
- Current risk:
  - Template compatibility may confuse the recipe-only direction or preserve duplicate prompt-shape behavior.
- Suggested disposition:
  - keep if user/project templates are supported; mark compatibility-only in command/help UI.

### LC-022: Prompt Workbench current preset recipe migration pack
- Status: `needs verification`
- Location(s):
  - `packages/prompt-workbench/recipe-packs/current-presets/README.md:3`
  - `packages/prompt-workbench/recipe-packs/current-presets/README.md:5`
  - `packages/prompt-workbench/recipe-packs/current-presets/README.md:31`
  - `packages/prompt-workbench/recipe-packs/current-presets/README.md:33`
- Category:
  - migration resource / command alias / stale resource
- Evidence:
  - `recipe equivalents of Prompt Workbench's current built-in Markdown templates`
  - `distribution and migration source, not a runtime built-in recipe directory`
  - `intentionally preserves current command names`
  - `remove the legacy hardcoded command map and built-in templates after parity is proven`
- Why it looks legacy:
  - The pack exists to migrate old built-in Markdown templates and command names to external recipes.
- Current risk:
  - Migration pack can become stale relative to current commands/recipes.
- Suggested disposition:
  - keep as migration source; verify parity and whether legacy hardcoded command map still exists.

### LC-023: PAM service compatibility barrel
- Status: `suspected legacy`
- Location(s):
  - `packages/pam/src/services.ts:1`
  - `packages/pam/src/services.ts:2`
  - `packages/pam/src/services.ts:3`
- Category:
  - stale export / compatibility barrel
- Evidence:
  - `Compatibility barrel for the PAM service layer after the core/runtime split.`
  - `New code should prefer operation-specific modules or core repositories/runners;`
  - `CLI and extension retain this path to avoid breaking existing scripts.`
- Why it looks legacy:
  - Explicitly preserved import path after a split/refactor.
- Current risk:
  - New code may keep importing the compatibility barrel rather than the intended modules.
- Suggested disposition:
  - keep if external scripts import it; add lint/docs guidance for new internal imports if needed.

### LC-024: PAM SDK schema project aliases and JSON Schema compatibility
- Status: `needs verification`
- Location(s):
  - `packages/pam/src/sdk/schema.ts:6`
  - `packages/pam/src/sdk/schema.ts:21`
  - `packages/pam/src/sdk/schema.ts:59`
  - `packages/pam/src/sdk/schema.ts:99`
- Category:
  - schema alias / version alias / compatibility adapter
- Evidence:
  - `ProjectSafeParseResult` includes `ok`, `value`, and `issues` aliases.
  - `function attachProjectSchemaAliases...`
  - `if (isObject(value) && ... JSON Schema object) return z.jsonSchema(value as JsonSchema)`
  - `const zWithProjectAliases = new Proxy(zod as any, { ... if (prop === "integer") ... if (prop === "jsonSchema") ... if (prop === "record") ... })`
- Why it looks legacy:
  - Zod schemas are augmented with project-specific alias fields and JSON Schema conversion paths.
- Current risk:
  - Schema API can diverge from standard Zod semantics; aliases may become public contract accidentally.
- Suggested disposition:
  - ask human whether aliases are intentional SDK ergonomics or migration compatibility.

### LC-025: Improvement Kit SDK naming aliases
- Status: `needs verification`
- Location(s):
  - `packages/improvement-kit/src/sdk.ts:1`
  - `packages/improvement-kit/src/install.ts:26`
- Category:
  - stale export / object alias
- Evidence:
  - `createImprovementKitRuntime, createImprovementRuntime, getImprovement, getImprovementKit, getImprovementKitRuntime, getImprovementRuntime`
  - `export const installImprovementKitExtension = installImprovementKit;`
- Why it looks legacy:
  - The SDK exports both `ImprovementKit` and shorter `Improvement` naming variants plus installer aliases.
- Current risk:
  - Multiple canonical names for the same API surface.
- Suggested disposition:
  - verify intended public naming policy; document preferred names.

### LC-026: Improvement Kit local TypeBox fallback
- Status: `needs verification`
- Location(s):
  - `packages/improvement-kit/src/tools/feedbackRecordTool.ts:9`
  - `packages/improvement-kit/src/tools/feedbackRecordTool.ts:18`
  - `packages/improvement-kit/src/tools/feedbackRecordTool.ts:20`
- Category:
  - fallback behavior / compatibility adapter
- Evidence:
  - `const fallbackType = { String: ..., Literal: ..., Union: ..., Optional: ..., Array: ..., Object: ... }`
  - `const Type = loadTypeBox() ?? fallbackType;`
  - `try { return require("typebox").Type ... } catch { return undefined; }`
- Why it looks legacy:
  - Tool schema registration silently uses a local TypeBox-like shim if `typebox` is unavailable.
- Current risk:
  - Compatibility shim may diverge from real TypeBox behavior or hide dependency/configuration failures.
- Suggested disposition:
  - keep if optional dependency support is required; otherwise make TypeBox dependency explicit.

### LC-027: Shared prompt fragment type alias
- Status: `suspected legacy`
- Location(s):
  - `packages/shared/src/prompt/fragments.ts:17`
  - `docs/plans/prompt-workbench-shared-prompt/02-shared-prompt-substrate.md:136`
- Category:
  - object alias / stale export
- Evidence:
  - `Compatibility alias for callers that import from the shared prompt package explicitly.`
  - `export type PromptFragment = PromptMaterialFragment;`
- Why it looks legacy:
  - The alias exists only for compatibility with callers using the older/shared prompt package name.
- Current risk:
  - Duplicate type names can obscure the canonical data model.
- Suggested disposition:
  - keep if external callers exist; otherwise deprecate the alias in docs/types.

### LC-028: Misspelled doc compatibility path
- Status: `suspected legacy`
- Location(s):
  - `packages/pam/docs/plans/agent-concurrency-deffered.md:3`
- Category:
  - docs-only / stale resource
- Evidence:
  - `Misspelled compatibility path. Prefer docs/plans/agent-concurrency-deferred.md for new links and edits.`
- Why it looks legacy:
  - A misspelled file is intentionally retained as a compatibility path.
- Current risk:
  - Duplicate/stale doc path can attract new edits in the wrong file.
- Suggested disposition:
  - keep as redirect only if inbound links exist; otherwise delete after link audit.


## Grep Queries Used

- `rg -n "legacy|compat|deprecated|backward|backcompat|migration|migrate|transitional|alias|fallback|mirror|stale|old|previous|removed|no longer|TODO.*remove|schema alias" packages docs -g '!node_modules' -g '!dist'`
- `find packages -type f | sort`
  - Result used for coverage: 503 package files listed, spanning `packages/hunkdiff`, `packages/improvement-kit`, `packages/pam`, `packages/prompt-workbench`, and `packages/shared`.
- `rg -n "(command|cmd|cli|subcommand|shortcut|alias|aliases|hidden|deprecated)" packages tests docs -g '!node_modules' -g '!dist'`
- `rg -n "(process\.env|env\.|ENV|environment|LEGACY|OLD|PREVIOUS|COMPAT|DEPRECATED|FALLBACK)" packages tests docs -g '!node_modules' -g '!dist'`
- `rg -n "(schemaVersion|schema_version|versionAlias|schema alias|aliasSchema|deprecated.*field|artifactType|artifact_type|fallbackId|legacy-default|default.*id|previous.*id|old.*id|migrate|migration)" packages tests docs -g '!node_modules' -g '!dist'`
- `rg -n "aliases?:|Legacy alias|alias only|remain compatible|compatibility wrapper|compatibility adapter|compatibility facade|fallback remains|detached fallback|old aliases still work" packages/pam packages/improvement-kit packages/shared docs -g '!node_modules' -g '!dist'`
- `rg -n "PAM_FEEDBACK_LEGACY_MIRROR|PAM_EXECUTOR_DAEMON_ENDPOINT|PAM_DAEMON_ENDPOINT|PAM_EXECUTOR|PAM_STORE_BACKEND|PAM_STORE_DIR|PAM_SESSION_ROOTS|IMPROVEMENT_KIT_SESSION_ROOTS|IMPROVEMENT_KIT_STORE_DIR|HUNK_PI_COMMAND" packages docs -g '!node_modules' -g '!dist'`
- `rg -n "legacy|Legacy|compat|Compat|deprecated|Deprecated|migrateJsonStoreToSqlite|importJsonStoreIfEmpty|KNOWN_AGENT_ROLES|validateWorkService|session tools remain compatibility wrappers|old manifests|old dashboard|old aliases" packages/pam packages/improvement-kit packages/shared docs -g '!node_modules' -g '!dist'`
- `rg -n "fallback|Fallback|default.*fallback|handoff|detached|daemon|JsonStore|SQLite|state_snapshots|raw_json|assistant_text_fallback|schema-valid assistant JSON fallback" packages/pam packages/improvement-kit packages/shared docs -g '!node_modules' -g '!dist'`
- `rg -n "legacy|compat|deprecated|backward|backcompat|migration|migrate|transitional|alias|fallback|mirror|stale|old|previous|removed|no longer|TODO.*remove|schema alias" packages docs -g '!node_modules' -g '!dist' -g '!docs/plans/legacy-code-inventory.md'`
- `ast-grep --pattern 'export { $A as $B }' --lang typescript packages`
- `ast-grep --pattern '$A ?? $B' --lang typescript packages`
- `ast-grep --pattern 'process.env.$A || process.env.$B' --lang typescript packages`
- `ast-grep --pattern 'process.env.$A ?? process.env.$B' --lang typescript packages`
- `rg -n "legacy schema|legacy parser|legacy templates|current built-in Markdown templates|hardcoded commands still win|compatibility path" packages/prompt-workbench docs -g '!node_modules' -g '!dist'`
- `rg -n "Compatibility barrel|attachProjectSchemaAliases|zWithProjectAliases|Compatibility alias|installImprovementKitExtension|fallbackType|loadTypeBox" packages/pam packages/improvement-kit packages/shared docs -g '!node_modules' -g '!dist'`

Notes:
- The command searches using `packages tests docs` reported `rg: tests: No such file or directory` because this repository stores tests under package-local `packages/*/test` directories rather than a root `tests` directory. The `packages` portion still covered package-local tests.
- The broad `ast-grep` search for `$A ?? $B` produced too much output to parse; targeted env-var AST searches produced the daemon recovery env fallback hits listed above.

## Open Questions for Human

- LC-001 resolved: PAM now enforces TypeScript/typed agent definitions by removing Markdown Pi-native agent import from runtime discovery and CLI import.
- Which slash-command aliases are public compatibility commitments versus convenience aliases that can be hidden or deprecated?
- LC-005 resolved: the PAM-specific feedback wrapper was removed; agents should use the canonical Improvement Kit `feedback_record` tool directly.
- Are PAM session-search wrappers still needed now that `pam_find_sessions` is removed from the default active tool surface?
- How long must JSON store to SQLite migration support remain available?
- Should detached executor fallback be test/dev-only, or is it a supported product path when no daemon is available?
- Should assistant text JSON fallback remain accepted when `pam_final_output` is missing?
- Can support for old non-replayable manifests be bounded by date/version, or must all manifests remain inspectable indefinitely?
- Are generated learning proposal artifacts under `packages/pam/docs/plans/.../artifacts` required audit evidence, or stale snapshots that should move elsewhere?
- Should shared forms deprecate JSON-schema-oriented API names now that Zod is canonical?
- Should `packages/shared/README.md` be updated to reflect the package's current non-empty role?
- Should Prompt Workbench continue accepting `prompt-workbench.recipe.v1` recipe schemas, and for how long?
- Is Prompt Workbench legacy raw parser behavior still used outside tests, or can strict parsing become the only path?
- Which PAM SDK schema aliases (`ok`, `value`, `z.integer`, `z.jsonSchema`, one-arg `z.record`) are intentional ergonomics versus migration support?
- Should Improvement Kit keep both `Improvement` and `ImprovementKit` API names public?
- Should the local TypeBox fallback in `feedbackRecordTool` remain, or should missing TypeBox be treated as configuration failure?
