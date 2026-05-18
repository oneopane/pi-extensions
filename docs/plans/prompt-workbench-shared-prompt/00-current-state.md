# 00 — Current state

This document records the baseline repository reality that the plan must preserve and migrate from. It reflects the state before the first shared prompt substrate implementation slice.

## Prompt Workbench today

Package:

```text
packages/prompt-workbench/
```

Prompt Workbench is currently a template-driven prompt-improvement extension.

Important files:

```text
packages/prompt-workbench/types.ts
packages/prompt-workbench/template-loader.ts
packages/prompt-workbench/template-parser.ts
packages/prompt-workbench/prompt-builder.ts
packages/prompt-workbench/parser.ts
packages/prompt-workbench/command-map.ts
packages/prompt-workbench/index.ts
packages/prompt-workbench/ui/
packages/prompt-workbench/templates/builtin/*.md
```

### Current template model

`types.ts` defines `PromptTemplate`:

```ts
type PromptTemplate = {
  id: string;
  label: string;
  description: string;
  defaultOptions: Partial<ImproveOptions>;
  selectionHints: string[];
  body: string;
  sourcePath: string;
};
```

`WorkbenchState` currently requires:

```ts
templateId: string;
template: PromptTemplate;
```

There are no recipe, primitive, shared materialization, or render manifest fields yet.

### Current template loading

`template-loader.ts` loads Markdown templates from:

```text
1. packages/prompt-workbench/templates/builtin
2. ~/.pi/agent/prompt-workbench/templates
3. <cwd>/.pi/prompt-workbench/templates
```

Later directories override earlier entries by template ID.

Current loader does not support:

- `.recipe.yaml`
- `.recipe.json`
- `PROMPT_WORKBENCH_RECIPE_PATHS`
- XDG recipe paths
- render manifests

### Current template parsing

`template-parser.ts` parses Markdown files with YAML frontmatter and body content.

It validates:

- `id`
- `label`
- `description`
- `defaultOptions`

It includes an optional YAML module resolver and a simple fallback parser.

### Current commands

`command-map.ts` hardcodes domain commands:

```ts
prompt:improve      -> coding-agent-request
prompt:agent        -> coding-agent-request
prompt:prd          -> prd
prompt:dictation    -> dictation-cleanup
prompt:concise      -> concise-instruction
prompt:criteria     -> acceptance-criteria
prompt:questions    -> questions-assumptions
prompt:analyze      -> first-principles-analysis
prompt:design       -> design-architecture-request
prompt:investigate  -> read-only-investigation
```

This hardcoded command map is the primary thing recipe-generated commands eventually replace.

### Current prompt builder

`prompt-builder.ts` builds an internal model prompt from:

- core no-execution instructions,
- raw capture semantics,
- correction note rules,
- context rules,
- XML-like output rules,
- selected template body,
- options,
- raw capture,
- correction notes,
- current draft,
- context XML.

It already contains the correct invariant:

```text
Do NOT answer the user's request. Do NOT execute the request.
Only produce an improved prompt that the user may later submit.
```

### Current output parser/apply behavior

`parser.ts` parses:

```xml
<improved_prompt>...</improved_prompt>
<assumptions>...</assumptions>
<questions>...</questions>
<change_log>...</change_log>
```

But it also composes all parsed sections into a single Markdown draft via `composeParsedOutputText()`.

Current preview/apply behavior often applies `state.currentDraft`, which may include:

- improved prompt,
- assumptions,
- questions,
- change log.

Target behavior should change default accept/copy to use only `parsedOutput.improvedPrompt`, while still displaying notes separately.

## Shared package today

Package:

```text
packages/shared/
```

Current exports:

```ts
export * as improvement from "./improvement/index";
export * as forms from "./forms/index";
export * as toolBox from "./toolbox/index";
export * as storage from "./storage/index";
export * as pi from "./pi/index";
```

Current `package.json` exports:

```json
{
  ".": "./src/index.ts",
  "./improvement": "./src/improvement/index.ts",
  "./forms": "./src/forms/index.ts",
  "./toolbox": "./src/toolbox/index.ts",
  "./storage": "./src/storage/index.ts",
  "./pi": "./src/pi/index.ts"
}
```

There is currently no:

```text
packages/shared/src/prompt/
```

Therefore all shared prompt substrate work is new implementation.

## PAM today

Package:

```text
packages/pam/
```

PAM already depends on `@oneopane/shared`, but it has its own prompt DSL in:

```text
packages/pam/src/sdk/prompt.ts
```

That DSL includes:

```ts
prompt.text(...)
prompt.ref(...)
prompt.file(...)
prompt.template(ctx => ...)
prompt.section(...)
prompt.compose(...)
prompt.when(predicateFn, ...)
prompt.unless(predicateFn, ...)
prompt.map(...)
prompt.join(...)
prompt.truncate(...)
```

Important distinction: PAM's current `PromptFragment` supports trusted TypeScript callbacks. That makes it a trusted runtime DSL, not a data-only shared asset format.

For v1, this plan does not move PAM's prompt DSL wholesale into shared.

## Key current-state implications

- Shared prompt substrate must be added from scratch.
- Prompt Workbench migration must preserve current hardcoded commands until recipe parity exists.
- Prompt Workbench template files remain the compatibility baseline during migration.
- PAM prompt DSL overlap must be handled explicitly to avoid duplicate/conflicting abstractions.
- Default Prompt Workbench apply behavior needs a targeted cleanup separate from recipe migration.
