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
