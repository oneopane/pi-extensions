# PAM agent dispatch model

PAM has two separate concepts that should not be conflated:

- **Agent definitions** are typed registry entries. They define an agent ID, input schema, output schema, defaults, prompt/task rendering, and policy defaults. Tools: `pam_list_agents`, `pam_show_agent`, `pam_reload_registry`.
- **Agent sessions / durable instances** are runtime records with normal Pi session bindings. They represent execution continuity and SDK session state. Tools: `pam_agents`, `pam_agent_show`.

## Invocation defaults

Calling a known agent should not require browsing the whole registry first. If a workflow already names an agent and has valid input, dispatch it directly.

Default dispatch uses a fresh invocation/session:

- `pam_call_agent` defaults to `target: "new"`.
- `pam_run_agent` uses `target: "new"`.
- `pam_run_parallel` forces each task to `target: "new"` so scout/fan-out work is independent.
- `target: "reuse"` is reserved for explicit continuity with an existing durable session.

Use `pam_run_typed` when schema-validated structured input/output is required. Use `pam_call_agent` when the caller needs durable normal-session behavior and the final response directly.

## Discovery guidance

Do not call `pam_list_agents` as a prelude to every dispatch. Use registry listing/showing only when:

- the user asks to browse/select agents,
- the agent ID is unknown or ambiguous,
- input construction requires schema/default inspection,
- debugging registry state or a failed/invalid invocation.

## Structured output and failure classes

Typed model-backed agents must finish by calling the provider-level `pam_final_output` structured-output tool. PAM validates that payload against the declared output schema and records `output_invalid` when the final tool is missing, duplicated, interrupted by trailing text, timed out, or schema-invalid.

If no `pam_final_output` call is captured, PAM may accept assistant-text JSON only as a non-executing fallback after schema validation. This preserves compatibility for controlled/model outputs but does not execute fallback-parsed text as a tool. Repair turns remain bounded: PAM can ask for a final-output follow-up and validate the repair payload without moving repair orchestration into shared parsing code.

- `output_invalid`: the model/tool result failed the declared output schema or did not call `pam_final_output` correctly.
- `failed`: runtime, SDK session, tool, policy, unknown-agent, or other execution failure.

Always classify these before retrying.

## Policy-scoped invocation

Typed policy definitions may declare:

```ts
orchestration: {
  allowedAgents: ["repo-scout", "validator"]
}
```

When present, PAM blocks invocation of target agents outside the allowlist. This supports least-privilege agent discovery/invocation workflows.
