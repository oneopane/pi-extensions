# AGENTS.md

> Purpose: PAM is complex enough to need a strong package-local guide.


## 1. Package role

- Pi-native durable typed/composite agent runtime and orchestration SDK.

## 2. Main concepts

- Typed agents.
- Composite agents.
- Flows.
- Policies.
- Runs/tasks/invocations.
- ProgramRun/NodeRun.
- Manifests.
- Durable events.
- Structured output.

## 3. Public model-facing tools

- `pam_run`
- `pam_flow`
- `pam_jobs`
- `pam_registry_compact`
- `pam_doctor`
- `pam_artifacts`

## 4. Trusted code boundary

- Loading definitions executes local TypeScript.
- Agent-created definitions are drafts until approved.

## 5. Storage/runtime

- SQLite default for new stores.
- Existing JSON stores preserved.
- Be careful with migrations and durable compatibility.

## 6. Policy enforcement

- Named policy conventions:
  - `no-tools`
  - `read-only`
  - `repo-edit`
  - `shell-limited`
  - `full-local`
- Policy should affect actual SDK tool configuration, not just metadata.

## 7. Flow/runtime boundaries

- PAM owns orchestration.
- Generic feedback stays in Improvement Kit.
- Generic session indexing stays in shared.
- User roles/workflows should not become PAM core unless generally applicable.

## 8. UI/rendering

- Use shared/generic toolbox patterns where appropriate.
- Keep compact LLM-facing tool outputs bounded.

## 9. Testing pointer

- Read root `TESTING.md`.
- Consider adding `packages/pam/TESTING.md` for detailed PAM suites.

## 10. Common pitfalls

- Breaking durable event compatibility.
- Adding semantic roles to core.
- Skipping policy enforcement tests.
- Treating cancellation as side-effect rollback.
- Moving generic systems into PAM.
