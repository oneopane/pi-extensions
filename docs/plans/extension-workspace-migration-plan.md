# 1. Updated Design

## Workspace structure

Target repo:

```text
/Users/oneopane/Documents/code/pi-extensions/
  package.json
  tsconfig.base.json
  README.md

  packages/
    shared/
    improvement-kit/
    pam/
    prompt-workbench/
```

Package names:

```text
@oneopane/pi-extensions
@oneopane/shared
@oneopane/improvement-kit
@oneopane/persistent-agent-mesh
@oneopane/prompt-workbench
```

## Package roles

### `packages/shared`

Headless shared package. It should not register Pi commands, tools, skills, prompts, or UI surfaces on import.

Target responsibilities:

```text
packages/shared/src/
  index.ts
  improvement/
  forms/
  toolbox/
  storage/
  pi/
```

It should contain:

- Core Improvement Kit domain model and runtime
- Durable storage helpers
- Feedback/proposal/evidence core logic
- Schema form collection/validation primitives
- Reusable tool-box renderer utilities
- Generic Pi extension helper utilities

Canonical imports:

```ts
import { createImprovementRuntime } from "@oneopane/shared/improvement";
import { toolBox } from "@oneopane/shared";
import { createRenderers } from "@oneopane/shared/toolbox";
```

### `packages/improvement-kit`

Pi extension surface built on `@oneopane/shared`.

It should own the unified user/model-facing improvement surface:

- `/fb ...`
- `/form ...`
- `feedback_record`
- proposal/review commands
- auto-discovered feedback domains
- compatibility exports during migration

It may re-export shared APIs for compatibility, but core logic should live in `@oneopane/shared`.

### `packages/pam`

Persistent Agent Mesh extension and SDK.

It should own:

- PAM Pi extension entrypoint
- `/pam`, `/pam:*` commands
- `pam_*` model-facing tools
- PAM resources via `resources_discover`
- PAM SDK exports for future PAM-based extensions
- Typed agent/program/policy registry logic

It should depend on `@oneopane/shared` for improvement/feedback integration, not on `packages/improvement-kit/src/...`.

### `packages/prompt-workbench`

Prompt Workbench Pi extension.

It should own:

- `/prompt:*` commands
- prompt transformation workflows
- built-in workbench templates
- prompt workbench UI

It may later use `@oneopane/shared` for common UI/forms/tooling, but that can be incremental.

## Pi manifest

Root `package.json` should be the canonical Pi package manifest:

```json
{
  "pi": {
    "extensions": [
      "./packages/improvement-kit/index.ts",
      "./packages/pam/index.ts",
      "./packages/prompt-workbench/index.ts"
    ]
  }
}
```

`packages/shared` should not be listed in the Pi manifest.

PAM can continue to load its own skills/prompts through `resources_discover` inside `packages/pam/index.ts`.

## Dependency direction

Target dependency graph:

```text
@oneopane/improvement-kit ─┐
@oneopane/persistent-agent-mesh ─┼──> @oneopane/shared
@oneopane/prompt-workbench ──────┘
```

Avoid:

```ts
import { x } from "../../../improvement-kit/src/sdk";
import { y } from "../pam/src/services/internal";
```

Prefer:

```ts
import { getImprovementRuntime } from "@oneopane/shared/improvement";
import { defineAgent } from "@oneopane/persistent-agent-mesh";
```

Pi core packages should eventually follow Pi docs best practice:

```json
"peerDependencies": {
  "@earendil-works/pi-coding-agent": "*",
  "@earendil-works/pi-tui": "*",
  "@earendil-works/pi-ai": "*",
  "typebox": "*"
}
```

Runtime third-party deps should stay in `dependencies`.

## Migration from old layout

Old live source remains at:

```text
~/.pi/agent/extensions/pam
~/.pi/agent/extensions/prompt-workbench
~/.pi/agent/extensions/improvement-kit
```

Migration should be phased:

1. Refactor and validate inside `/Users/oneopane/Documents/code/pi-extensions`.
2. Install the repo locally with:

   ```bash
   pi install /Users/oneopane/Documents/code/pi-extensions
   ```

3. Disable old direct extension entries in `~/.pi/agent/settings.json` to avoid duplicate commands/tools.
4. Once stable, push to `github.com/oneopane/pi-extensions`.
5. Other machines can install with:

   ```bash
   pi install git:github.com/oneopane/pi-extensions
   ```

## Command/tool naming conventions

Keep existing stable surfaces:

```text
/pam
/pam:*
pam_*

/prompt:*
/fb
/form
feedback_record
```

New commands should be namespaced:

```text
/pam:...
/prompt:...
/fb ...
/form ...
```

New model tools should use snake_case and package prefixes:

```text
pam_*
feedback_*
prompt_*
```

`@oneopane/shared` must never register commands/tools as an import side effect.

---

# 2. Implementation Plan

## Step 1 — Confirm baseline state

### Objective

Ensure the repo is clean before refactoring.

### Commands

```bash
cd /Users/oneopane/Documents/code/pi-extensions
jj status
jj log -r '::@' --limit 8
```

### Acceptance criteria

- `jj status` reports no working-copy changes.
- Recent commits include the four bootstrap/copy commits.

---

## Step 2 — Normalize workspace metadata

### Objective

Make the root package ready as a public/local Pi package.

### Edits

Edit:

```text
/Users/oneopane/Documents/code/pi-extensions/package.json
```

Add/update fields:

```json
{
  "name": "@oneopane/pi-extensions",
  "private": true,
  "type": "module",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/oneopane/pi-extensions.git"
  },
  "keywords": ["pi-package"],
  "workspaces": ["packages/*"]
}
```

Keep:

```json
"pi": {
  "extensions": [
    "./packages/improvement-kit/index.ts",
    "./packages/pam/index.ts",
    "./packages/prompt-workbench/index.ts"
  ]
}
```

### Acceptance criteria

- Root package remains private.
- Pi manifest still points only to extension entrypoints.
- `packages/shared` is not listed as an extension.

### Validation

```bash
cd /Users/oneopane/Documents/code/pi-extensions
node -e 'JSON.parse(require("fs").readFileSync("package.json", "utf8")); console.log("ok")'
```

---

## Step 3 — Expand shared package export scaffold

### Objective

Prepare `@oneopane/shared` for extracted modules.

### File operations

Create directories:

```text
packages/shared/src/improvement/
packages/shared/src/forms/
packages/shared/src/toolbox/
packages/shared/src/storage/
packages/shared/src/pi/
```

Edit:

```text
packages/shared/package.json
```

Set exports:

```json
"exports": {
  ".": "./src/index.ts",
  "./improvement": "./src/improvement/index.ts",
  "./forms": "./src/forms/index.ts",
  "./toolbox": "./src/toolbox/index.ts",
  "./storage": "./src/storage/index.ts",
  "./pi": "./src/pi/index.ts"
}
```

Create placeholder index files:

```text
packages/shared/src/improvement/index.ts
packages/shared/src/forms/index.ts
packages/shared/src/toolbox/index.ts
packages/shared/src/storage/index.ts
packages/shared/src/pi/index.ts
```

Each can initially contain:

```ts
export {};
```

Edit:

```text
packages/shared/src/index.ts
```

To:

```ts
export * as improvement from "./improvement/index";
export * as forms from "./forms/index";
export * as toolBox from "./toolbox/index";
export * as storage from "./storage/index";
export * as pi from "./pi/index";
```

### Acceptance criteria

- Shared package has subpath exports.
- No runtime behavior changes yet.

---

## Step 4 — Add workspace dependency links

### Objective

Allow packages to import `@oneopane/shared`.

### Edits

Edit:

```text
packages/improvement-kit/package.json
packages/pam/package.json
packages/prompt-workbench/package.json
```

Add as needed:

```json
"dependencies": {
  "@oneopane/shared": "workspace:*"
}
```

Do not change imports yet.

### Acceptance criteria

- Package JSON files parse.
- No source code changes required in this step.

---

## Step 5 — Move generic tool-box code into shared

### Objective

Extract the lowest-risk generic shared UI utility first.

### File operations

Move:

```text
packages/improvement-kit/src/ui/toolBox/*
```

To:

```text
packages/shared/src/toolbox/
```

Then remove the empty directory:

```text
packages/improvement-kit/src/ui/toolBox/
```

### Edits

Update imports in files matching:

```bash
rg -l "src/ui/toolBox|ui/toolBox|toolBox" packages/improvement-kit packages/pam packages/prompt-workbench
```

Expected replacements:

```ts
from "../src/ui/toolBox/..."
```

to:

```ts
from "@oneopane/shared/toolbox"
```

or specific relative imports inside `packages/shared/src/toolbox`.

Edit:

```text
packages/improvement-kit/index.ts
```

Replace the old toolBox export with:

```ts
export * as toolBox from "@oneopane/shared/toolbox";
```

### Acceptance criteria

- `rg "src/ui/toolBox|ui/toolBox" packages` finds no production imports.
- `@oneopane/improvement-kit` still exports `toolBox` for compatibility.
- Tool-box tests either move to `packages/shared/test` or import from `@oneopane/shared/toolbox`.

### Validation

```bash
cd /Users/oneopane/Documents/code/pi-extensions
rg "src/ui/toolBox|ui/toolBox" packages
bun test packages/improvement-kit/test/tool-box-*.test.ts
```

---

## Step 6 — Move schema form core into shared

### Objective

Extract reusable schema form logic.

### File operations

Move:

```text
packages/improvement-kit/src/forms/*
```

To:

```text
packages/shared/src/forms/
```

If `schemaFormView.ts` is generic, move:

```text
packages/improvement-kit/src/ui/schemaFormView.ts
```

To:

```text
packages/shared/src/forms/schemaFormView.ts
```

### Edits

Edit:

```text
packages/shared/src/forms/index.ts
```

Export public form APIs.

Update imports in:

```text
packages/improvement-kit/src/commands/formCommands.ts
packages/improvement-kit/src/install.ts
packages/improvement-kit/src/sdk.ts
packages/improvement-kit/test/schema-form.test.ts
packages/improvement-kit/test/wizard.test.ts
```

Replace old local imports with:

```ts
from "@oneopane/shared/forms"
```

### Acceptance criteria

- Form commands still live in `improvement-kit`.
- Form logic lives in `shared`.
- No imports reference `packages/improvement-kit/src/forms`.

### Validation

```bash
cd /Users/oneopane/Documents/code/pi-extensions
rg "src/forms|\\.\\./forms|\\.\\./\\.\\./forms" packages/improvement-kit packages/pam packages/prompt-workbench
bun test packages/improvement-kit/test/schema-form.test.ts packages/improvement-kit/test/wizard.test.ts packages/improvement-kit/test/form-commands.test.ts
```

---

## Step 7 — Move storage and evidence primitives into shared

### Objective

Extract reusable durable storage and evidence helpers.

### File operations

Move:

```text
packages/improvement-kit/src/storage/*
packages/improvement-kit/src/evidence/*
```

To:

```text
packages/shared/src/storage/
packages/shared/src/improvement/evidence/
```

Possible final paths:

```text
packages/shared/src/storage/events.ts
packages/shared/src/storage/ids.ts
packages/shared/src/storage/jsonBackend.ts
packages/shared/src/storage/paths.ts
packages/shared/src/storage/store.ts
packages/shared/src/improvement/evidence/evidenceRefs.ts
packages/shared/src/improvement/evidence/sessionSearch.ts
```

### Edits

Edit exports:

```text
packages/shared/src/storage/index.ts
packages/shared/src/improvement/index.ts
```

Update imports in:

```text
packages/improvement-kit/src/**/*
packages/improvement-kit/test/**/*
packages/pam/src/**/*
packages/pam/test/**/*
```

Use:

```ts
from "@oneopane/shared/storage"
from "@oneopane/shared/improvement"
```

### Acceptance criteria

- Storage primitives are no longer owned by `improvement-kit`.
- Existing Improvement Kit commands/tools still use them through shared.
- PAM compatibility tests still pass.

### Validation

```bash
cd /Users/oneopane/Documents/code/pi-extensions
rg "improvement-kit/src/storage|src/storage|\\.\\./storage" packages
bun test packages/improvement-kit/test/storage.test.ts packages/improvement-kit/test/evidence.test.ts packages/improvement-kit/test/session-search.test.ts
```

---

## Step 8 — Move feedback/proposal core into shared

### Objective

Make shared the owner of Improvement Kit core logic.

### File operations

Move:

```text
packages/improvement-kit/src/feedback/*
packages/improvement-kit/src/improvements/*
packages/improvement-kit/src/domains/registry.ts
packages/improvement-kit/src/types.ts
packages/improvement-kit/src/constants.ts
packages/improvement-kit/src/api.ts
packages/improvement-kit/src/runtime.ts
```

To:

```text
packages/shared/src/improvement/
```

Suggested final structure:

```text
packages/shared/src/improvement/
  index.ts
  api.ts
  constants.ts
  runtime.ts
  types.ts
  domains/
    registry.ts
  feedback/
    records.ts
    service.ts
    think.ts
  proposals/
    actionRunners.ts
    candidates.ts
    proposals.ts
    service.ts
  evidence/
```

### Edits

Edit:

```text
packages/shared/src/improvement/index.ts
```

Export canonical APIs:

```ts
export * from "./api";
export * from "./runtime";
export * from "./types";
export * from "./constants";
```

Keep compatibility aliases if needed:

```ts
export {
  getImprovementRuntime as getImprovementKit,
  createImprovementRuntime as createImprovementKitRuntime
} from "./runtime";
```

### Acceptance criteria

- Core feedback/proposal logic lives in shared.
- No commands/tools moved yet.
- `improvement-kit` imports shared core.

### Validation

```bash
cd /Users/oneopane/Documents/code/pi-extensions
bun test packages/improvement-kit/test/feedback-service.test.ts packages/improvement-kit/test/proposals.test.ts packages/improvement-kit/test/candidates.test.ts
```

---

## Step 9 — Convert `improvement-kit` into a thin surface package

### Objective

Leave only Pi extension-specific surfaces in `packages/improvement-kit`.

### Files that should remain in `improvement-kit`

```text
packages/improvement-kit/index.ts
packages/improvement-kit/src/install.ts
packages/improvement-kit/src/sdk.ts
packages/improvement-kit/src/commands/*
packages/improvement-kit/src/tools/*
packages/improvement-kit/src/domains/autodiscovery.ts
packages/improvement-kit/src/ui/proposalView.ts
packages/improvement-kit/src/ui/notify.ts
```

### Edits

Update these files to import core from:

```ts
@oneopane/shared/improvement
@oneopane/shared/forms
@oneopane/shared/toolbox
@oneopane/shared/storage
```

Edit:

```text
packages/improvement-kit/src/sdk.ts
```

To re-export compatibility surface:

```ts
export * from "@oneopane/shared/improvement";
export * as toolBox from "@oneopane/shared/toolbox";
export { default as installImprovementKitExtension } from "./install";
```

Adjust exact names to preserve current public exports.

### Acceptance criteria

- Importing `@oneopane/improvement-kit` still works for old consumers.
- Importing `@oneopane/shared/improvement` works for new consumers.
- Pi extension surfaces remain in `improvement-kit`.

### Validation

```bash
cd /Users/oneopane/Documents/code/pi-extensions
bun test packages/improvement-kit/test
```

---

## Step 10 — Update PAM to use shared Improvement APIs

### Objective

Remove PAM’s relative dependency on `packages/improvement-kit/src`.

### Edits

Update:

```text
packages/pam/src/integrations/improvementKit.ts
packages/pam/src/registerUi.ts
```

Replace imports like:

```ts
from "../../../improvement-kit/src/sdk"
from "../../../improvement-kit/src/runtime"
from "../../improvement-kit/src/sdk"
```

With:

```ts
from "@oneopane/shared/improvement"
```

or, if a UI/surface function is truly needed:

```ts
from "@oneopane/improvement-kit"
```

But prefer `@oneopane/shared`.

### Acceptance criteria

- `rg "improvement-kit/src|\\.\\./\\.\\./.*improvement-kit" packages/pam/src packages/pam/test` returns nothing.
- PAM still registers the `pam` feedback domain.
- `pam_record_insight` and `/pam fb ...` remain functional.

### Validation

```bash
cd /Users/oneopane/Documents/code/pi-extensions
rg "improvement-kit/src|\\.\\./\\.\\./.*improvement-kit" packages/pam/src packages/pam/test
bun test packages/pam/test/improvement-kit-compat.test.ts packages/pam/test/integration-pam-domain.test.ts
```

---

## Step 11 — Add PAM public SDK exports

### Objective

Support future extensions that build on PAM without importing PAM internals.

### Edits

Edit:

```text
packages/pam/package.json
```

Add:

```json
"exports": {
  ".": "./src/sdk/index.ts",
  "./extension": "./index.ts",
  "./programs": "./src/programs/index.ts",
  "./policy": "./src/sdk/policy.ts",
  "./prompt": "./src/sdk/prompt.ts",
  "./schema": "./src/sdk/schema.ts"
}
```

### Acceptance criteria

- Future packages can import `@oneopane/persistent-agent-mesh`.
- Extension entrypoint remains loadable through root Pi manifest.

### Validation

```bash
cd /Users/oneopane/Documents/code/pi-extensions
node -e 'const p=require("./packages/pam/package.json"); console.log(p.exports)'
```

---

## Step 12 — Add package-level typecheck scripts

### Objective

Make validation consistent from the repo root.

### Edits

Edit root:

```text
package.json
```

Add scripts:

```json
"scripts": {
  "typecheck": "bun run typecheck:improvement-kit && bun run typecheck:pam && bun run typecheck:prompt-workbench && bun run typecheck:shared",
  "typecheck:shared": "tsc -p packages/shared/tsconfig.json",
  "typecheck:improvement-kit": "tsc -p packages/improvement-kit/tsconfig.json",
  "typecheck:pam": "tsc -p packages/pam/tsconfig.json",
  "typecheck:prompt-workbench": "tsc -p packages/prompt-workbench/tsconfig.json",
  "test": "bun run test:improvement-kit && bun run test:pam",
  "test:improvement-kit": "cd packages/improvement-kit && bun test test",
  "test:pam": "cd packages/pam && bun test test"
}
```

Create if missing:

```text
packages/shared/tsconfig.json
packages/pam/tsconfig.json
```

Each should extend:

```json
{
  "extends": "../../tsconfig.base.json"
}
```

Adjust includes per package.

### Acceptance criteria

- `bun run typecheck` exists.
- `bun run test` exists.
- Typecheck does not require changing runtime behavior.

---

## Step 13 — Consolidate lockfiles

### Objective

Use one root workspace lockfile instead of package-level copied locks.

### File operations

Remove:

```text
packages/pam/bun.lock
packages/improvement-kit/bun.lock
```

Run from root:

```bash
cd /Users/oneopane/Documents/code/pi-extensions
bun install
```

This should create/update:

```text
bun.lock
node_modules/
```

### Acceptance criteria

- Root has a single lockfile.
- Package-level lockfiles are gone.
- `node_modules/` remains ignored.

### Validation

```bash
cd /Users/oneopane/Documents/code/pi-extensions
find packages -name bun.lock -print
test -f bun.lock
```

---

## Step 14 — Validate local Pi package loading without switching global config

### Objective

Test the repo package in isolation before disabling old extensions.

### Commands

Use a clean Pi invocation if available:

```bash
cd /Users/oneopane/Documents/code/pi-extensions
pi --no-extensions -e ./packages/improvement-kit/index.ts -e ./packages/pam/index.ts -e ./packages/prompt-workbench/index.ts
```

Or install temporarily as a local package:

```bash
pi install /Users/oneopane/Documents/code/pi-extensions
```

Then inspect:

```bash
pi list
```

### Acceptance criteria

- Pi can load all three extension entrypoints.
- No duplicate command/tool registration during isolated test.
- `/reload` works.

---

## Step 15 — Switch active Pi setup from old extension dirs to repo package

### Objective

Make the new repo the active development source.

### Operations

Install local package:

```bash
pi install /Users/oneopane/Documents/code/pi-extensions
```

Edit:

```text
~/.pi/agent/settings.json
```

Remove or disable old entries:

```json
"+extensions/improvement-kit/index.ts",
"+extensions/pam/index.ts",
"+extensions/prompt-workbench/index.ts"
```

Keep the package entry for:

```text
/Users/oneopane/Documents/code/pi-extensions
```

### Acceptance criteria

- Pi loads extensions from the repo package.
- Old direct extension entries do not load.
- No duplicate `/pam`, `/fb`, `/form`, or `/prompt:*` commands.

### Validation

Inside Pi:

```text
/reload
```

Then verify commands/tools manually:

```text
/pam:status
/fb list
/form skeleton
/prompt:improve test
```

---

## Step 16 — Prepare GitHub install path

### Objective

Make the repo installable as `github.com/oneopane/pi-extensions`.

### Edits

Update root README with:

```bash
pi install git:github.com/oneopane/pi-extensions
```

Add note:

```bash
pi install /Users/oneopane/Documents/code/pi-extensions
```

for local development.

### Validation

After pushing:

```bash
pi install git:github.com/oneopane/pi-extensions
```

or pinned:

```bash
pi install git:github.com/oneopane/pi-extensions@<tag>
```

---

# 3. Acceptance Criteria

Overall migration is complete when:

- Root package is installable as a Pi package.
- `@oneopane/shared` owns reusable/core logic.
- `@oneopane/improvement-kit` owns only unified Pi surface behavior plus compatibility re-exports.
- PAM no longer imports from sibling `improvement-kit/src` paths.
- Existing command/tool names remain stable:
  - `/pam`, `/pam:*`, `pam_*`
  - `/prompt:*`
  - `/fb`, `/form`, `feedback_record`
- The old `~/.pi/agent/extensions/*` copies are no longer required for active development.
- Local install works:

  ```bash
  pi install /Users/oneopane/Documents/code/pi-extensions
  ```

- Git install works after push:

  ```bash
  pi install git:github.com/oneopane/pi-extensions
  ```

# 4. Verification Strategy

Recommended checks after each meaningful step:

```bash
cd /Users/oneopane/Documents/code/pi-extensions
jj status
rg "improvement-kit/src|@lifeos|lifeos-agent-mesh" packages
```

Package JSON validation:

```bash
node -e 'for (const p of ["package.json","packages/shared/package.json","packages/improvement-kit/package.json","packages/pam/package.json","packages/prompt-workbench/package.json"]) { JSON.parse(require("fs").readFileSync(p,"utf8")); console.log("ok", p) }'
```

Tests:

```bash
bun test packages/improvement-kit/test
bun test packages/pam/test
```

Target typecheck:

```bash
bun run typecheck
```

Pi loading:

```bash
pi --no-extensions -e ./packages/improvement-kit/index.ts -e ./packages/pam/index.ts -e ./packages/prompt-workbench/index.ts
```

Final active config validation:

```text
/reload
/pam:status
/fb list
/form skeleton
/prompt:workbench test
```

# 5. Assumptions / Open Questions

- Assumption: `@oneopane/shared` should contain the core Improvement Kit runtime/API, not only generic UI utilities.
- Assumption: `@oneopane/improvement-kit` should remain the unified `/fb` and `/form` surface.
- Assumption: command/tool names should not change during this migration.
- Open question: should `packages/shared` expose compatibility names like `ImprovementKitApi`, or should canonical names become `ImprovementApi`?
- Open question: should Prompt Workbench stay mostly standalone for now, or should its overlay/components be extracted into `@oneopane/shared` soon?
- Open question: should package manifests use Pi-doc-recommended `peerDependencies` for Pi core packages immediately, or defer until after functionality is stable?
- Open question: should package-level `bun.lock` files be removed in favor of one root lockfile during this migration, or kept until all packages are fully workspace-aware?
