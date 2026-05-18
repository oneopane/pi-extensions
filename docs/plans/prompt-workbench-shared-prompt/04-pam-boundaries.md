# 04 — PAM boundaries

This document defines how the shared prompt substrate relates to PAM.

## Current PAM prompt DSL

PAM already has a prompt abstraction in:

```text
packages/pam/src/sdk/prompt.ts
```

It supports fragments such as:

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

Several fragment kinds contain trusted TypeScript callbacks:

```ts
{ kind: "template"; render: (ctx) => string | Promise<string> }
{ kind: "when"; predicate: (ctx) => boolean | Promise<boolean> }
{ kind: "map"; renderItem: (...) => PromptFragment }
```

These are PAM runtime constructs and should remain PAM-owned in v1.

## Firm v1 decision

```text
Do not move PAM's PromptFragment wholesale into shared v1.
```

Reason:

- shared prompt v1 should be serializable and data-first;
- PAM fragments can execute trusted TypeScript callbacks;
- Prompt Workbench recipes must not become executable plugin code;
- PAM already has registry, policy, approval, and runtime boundaries that shared prompt should not inherit.

## Target relationship

```text
shared prompt fragment = data-only materialization fragment
PAM prompt fragment    = trusted TypeScript runtime DSL
```

Later adapters can bridge the safe subset.

## Allowed future adapter

A conservative adapter may convert shared data fragments into PAM fragments:

```ts
function sharedFragmentToPamFragment(fragment: SharedPromptFragment): PamPromptFragment
```

Supported subset:

```text
text
ref
section
compose
join
truncate
```

Unsupported in shared-to-PAM adapter unless explicitly designed:

```text
artifact content reads
condition expressions that require PAM runtime context
trusted-code refs
```

## PAM-to-shared adapter

A PAM-to-shared adapter should only support serializable PAM fragments.

Safe-ish subset:

```text
text
ref
section
compose
join
truncate
```

PAM-only constructs should remain opaque or unsupported:

```text
prompt.template(fn)
prompt.when(predicateFn)
prompt.unless(predicateFn)
prompt.map(renderItemFn)
prompt.file(...) if it requires registry/runtime file resolution
```

## Dependency rules

Allowed:

```text
PAM -> @oneopane/shared/prompt, later for data-only types/materialization outputs
```

Disallowed:

```text
shared/prompt -> PAM
Prompt Workbench -> PAM runtime APIs, for normal prompt-preparation flows
PAM -> Prompt Workbench
```

## PAM remains owner of execution concerns

PAM owns:

- typed agents,
- trusted TypeScript definitions,
- registry reload,
- policy enforcement,
- approval workflow,
- sessions,
- runs/tasks/invocations,
- durable manifests,
- structured output validation,
- tools and tool policy.

Shared prompt may provide render provenance that PAM can incorporate into its invocation manifests later, but shared prompt is not an invocation manifest system by itself.

## Safe bridge for drafting PAM agents

A future Prompt Workbench recipe may help draft an agent spec, but it must not execute PAM work directly.

Safe flow:

```text
rough intent
  -> Prompt Workbench recipe: draft PAM agent/spec prompt
  -> user-visible AgentSpec/draft artifact
  -> explicit PAM action creates draft agent revision
  -> user approves through PAM
  -> PAM may execute through its own runtime/policy/session boundaries
```

Prompt Workbench may prepare text or data artifacts. PAM owns creation, approval, policy, manifests, and execution.

## Trusted-code refs

Shared may later represent trusted code references opaquely, for example:

```ts
type TrustedCodePromptRef = {
  type: "trusted-code-ref";
  id: string;
  owner: "pam";
};
```

But shared must not execute such refs. At most, shared can record or render metadata such as:

```text
[trusted prompt ref: pam:agent-system]
```

This is later work and should not be part of the minimal v1 unless required.
