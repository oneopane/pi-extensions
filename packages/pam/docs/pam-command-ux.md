# PAM command UX

Canonical program and action commands:

```text
/pam run program <program-id|--path path>
/pam registry programs
/pam registry show program <id>
/pam monitor [ref]
/pam resume <ref> <message>
/pam action
```

`/pam program run` is an alias only. Existing `/pam run <agent>`, `/pam inspect`, `/pam topology`, `/pam timeline`, `/pam browse`, and registry commands remain compatible.

The command UI uses reusable primitives:

- `src/ui/schemaForm.ts` for JSON-schema-derived input skeletons and fallback JSON editing.
- `src/ui/refPicker.ts` for generic PAM object ref selection.
- `src/ui/actionDefinitions.ts` and `src/ui/actionRunnerModal.ts` for the `/pam action` foundation.

The monitor command opens projections for `run`, `invocation`, `programRun`, and `agentSessionBinding` refs. It does not stream yet.

## `/pam:work` modes

`/pam:work` and `/pam work` provide a small role-neutral launcher over existing compact surfaces:

```text
/pam:work route [request...]
/pam:work run <target> [task...]
/pam:work background <target> [task...]
/pam:work flow preview|run|draft <spec>
/pam:work monitor [ref]
/pam:work jobs [list|show|await|logs|cancel|reconcile]
/pam:work status
```

The modes intentionally do not introduce PAM core roles such as worker/reviewer. `run` and `background` require an already registered typed/composite target; use `route` or `/pam registry agents` to discover targets.
