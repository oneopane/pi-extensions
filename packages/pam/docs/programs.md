# PAM programs

PAM **programs** are first-class durable orchestration artifacts. They produce `ProgramRun` and `NodeRun` projections; PAM does not introduce a separate workflow object.

For one-off multi-agent workflows, prefer `pam_flow` with constrained TypeScript. Natural-language flow specs require a configured compiler adapter and should be previewed before any run; direct natural runs require explicit ephemeral approval or a matching preview hash. See `docs/typescript-workflow-compiler.md` for natural-language preview/run/draft examples. Durable reusable workflows are saved as draft composite-agent revisions and approved through the normal revision lifecycle.

## Discover

```text
/pam registry programs
/pam registry show program <id>
/pam browse program
/pam open program:<id>
```

Programs are discovered from built-ins plus:

```text
.pi/pam/programs/*.ts
.pi/pam/programs/*.flow.json
.pi/pam/programs/*.flow.yaml
.pi/pam/programs/*.flow.yml
~/.pi/agent/pam/programs/*
```

Flow IR is the safer declarative path. Trusted TypeScript is explicit trusted-local code execution.

## Run

```text
/pam run program std.ralph.loop
/pam run program --path .pi/pam/programs/simple.flow.json
/pam run program --path .pi/pam/programs/review-loop.ts
```

TypeScript programs require an interactive trust confirmation showing path, hash, trust origin, and runtime. Loading a TypeScript program is equivalent to running local project code.

## Inspect and monitor

```text
/pam inspect programRun:<id>
/pam topology programRun:<id>
/pam timeline programRun:<id>
/pam monitor programRun:<id>
```

`ProgramRun`/`NodeRun` projections remain the source of truth. Normal Pi session bindings remain the conversation substrate for agent calls inside programs.

## Resume conversation

```text
/pam resume invocation:<id> <message>
/pam resume agentSessionBinding:<id> <message>
/pam resume programRun:<id> <message>
```

Resume resolves a stored normal Pi session when safe. Active steering remains deferred.
