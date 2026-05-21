# PAM TypeScript workflow compiler

PAM can preview, run, or draft TypeScript workflows through `pam_flow`.

## Preview a natural workflow

```ts
pam_flow({
  mode: "natural",
  action: "preview",
  spec: "Run reviewer and tester in parallel, then synthesize the findings."
})
```

Preview compiles to constrained TypeScript, validates safety rules, extracts agents/policies/flow shape, and reports missing agents before execution. Natural compilation is explicit: configure `PAM_WORKFLOW_COMPILER_MODEL`, provide `PAM_WORKFLOW_COMPILER_RESPONSE` for tests, or inject a compiler adapter. Without one, PAM returns a clear `compiler_unavailable` diagnostic instead of passing natural language through as TypeScript.

## Run ephemeral TypeScript

```ts
pam_flow({
  mode: "typescript",
  action: "run",
  input: { task: "Review the current diff" },
  spec: `export default async function run(ctx) {
    const reviews = await ctx.flow.parallel({
      correctness: ctx.flow.call("reviewer", { task: ctx.input.task }),
      tests: ctx.flow.call("validator", { task: ctx.input.task })
    });
    return reviews;
  }`
})
```

Ephemeral workflows are not saved as registry definitions. They run through PAM `createFlow`, so normal runs, invocations, manifests, and events are preserved.

For `mode: "natural"`, run a preview first. A natural-language run is blocked unless you pass `approval: "allow-ephemeral"` or provide the returned `sourceHash` as `previewHash` after reviewing the preview.

## Draft a reusable composite

```ts
pam_flow({
  mode: "natural",
  action: "draft",
  name: "review-and-test",
  spec: "Run review and validation in parallel, then summarize."
})
```

Drafts are created as durable saved PAM composite agent revisions with status `draft`; they are not active and require the normal approval path before routine use.

## Safety constraints

Ephemeral generated TypeScript may use `ctx.input` and `ctx.flow.*` orchestration APIs. It must not import modules, run top-level executable code outside the default async function, access Node/browser globals, use `this`, use computed access to banned globals, call arbitrary functions outside the constrained `ctx.flow` API, use dynamic `import()`, declare classes, construct functions/objects with `new Function`, or use imperative loop syntax (`while`, `do`, `for`, `for..of`, `for..in`). Use bounded `ctx.flow.loop` instead.
