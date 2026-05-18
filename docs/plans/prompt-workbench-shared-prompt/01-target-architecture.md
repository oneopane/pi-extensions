# 01 — Target architecture

## Core package responsibilities

```text
packages/shared/src/prompt/
  Data-only prompt assets, fragments, recipes, primitives, deterministic materialization,
  diagnostics, render manifests, artifact refs, and transformer contract types.

packages/prompt-workbench/
  Capture, workbench UI, recipe selection, model-backed prompt transformation,
  output parsing, preview, refine, copy/insert, and recipe command registration.

packages/pam/
  Typed agents/programs, trusted TypeScript definitions, policies, approval,
  sessions, durable execution, invocation manifests, structured output, and tools.
```

## Primary flows

### Prompt Workbench flow

```text
raw capture
  + selected recipe/primitives/options/context refs
  -> shared deterministic recipe/materialization output
  -> Prompt Workbench internal transformation prompt
  -> active model call
  -> parsed improved prompt + workbench notes
  -> preview/edit/refine
  -> insert/copy improved prompt only by default
```

Prompt Workbench transforms rough capture into a downstream prompt. It does not execute the downstream task.

### Shared materialization flow

```text
prompt asset/fragments/recipe
  + explicit render context
  + explicit resolvers
  -> rendered text
  + diagnostics
  + render manifest/provenance
```

Materialization is deterministic and contains no model calls.

### PAM flow

```text
typed agent/program definition
  + typed input
  + policy/approval/session state
  -> PAM prompt rendering/runtime invocation
  -> Pi session/model/tools
  -> structured output
  -> durable PAM run/task/invocation records
```

PAM may later adapt shared prompt materialization outputs or manifests, but PAM remains the execution boundary.

## Materialization vs transformation

### Materialization

```text
assets + params + context refs + budgets -> rendered prompt/artifact + render manifest
```

Properties:

- deterministic,
- no LLM,
- no command registration,
- no UI,
- explicit refs/resolvers,
- diagnostics and provenance returned.

### Transformation

```text
rendered meta-prompt + raw capture + output contract -> model output
```

Properties:

- model-backed,
- non-deterministic,
- owned by product surface such as Prompt Workbench,
- parser/apply semantics are product-specific.

## Dependency rules

Allowed:

```text
prompt-workbench -> shared/prompt
pam              -> shared/prompt, later and only for data/materialization pieces
shared/prompt    -> internal shared utilities with no PAM/PW dependency
```

Disallowed:

```text
shared/prompt -> prompt-workbench
shared/prompt -> pam
prompt-workbench -> pam runtime, for normal prompt-preparation flows
pam -> prompt-workbench
```

## Trust model

V1 shared prompt assets are data-first and serializable. They must not include arbitrary executable callbacks.

PAM's existing prompt DSL may remain trusted-code-based because PAM has its own registry, policy, approval, and execution boundaries. Shared prompt v1 should not inherit those runtime assumptions.

## Target end-state

Prompt Workbench should eventually register only:

```text
/prompt:workbench
/prompt:improve
/prompt:refine
```

plus recipe-generated commands discovered from external recipe files, such as:

```text
/prompt:prd
/prompt:investigate
/prompt:dictation
```

Current built-in domain templates should be migrated to an external recipe pack before removing legacy hardcoded commands.
