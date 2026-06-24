# AGENTS.md

## Role

`process-axi` registers Pi tools for safe local process and managed-job workflows.

## Boundaries

- Keep reusable process/job/log/check logic in `packages/shared/src/process-axi`.
- This package owns Pi registration, prompt guidance, and package docs only.
- Manage only process-axi registry jobs; do not kill arbitrary system processes.
- Keep HTTP checks loopback-only. External fetching belongs to web AXI tools.

## Validation

```bash
cd packages/process-axi && bun run typecheck
cd packages/process-axi && bun run test
```
