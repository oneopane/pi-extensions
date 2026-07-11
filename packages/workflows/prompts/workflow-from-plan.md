---
description: Convert a workflow-ready implementation plan into a pi-dynamic-workflows script
argument-hint: "<plan path> [output workflow path] [--run] [extra constraints]"
---
Convert the implementation plan into a `pi-dynamic-workflows` JavaScript workflow: $ARGUMENTS

Your job is to read the specified plan, extract the workflow metadata/objective manifest, and produce a raw JavaScript workflow script that can be passed to the `workflow` tool. Do not execute the workflow unless the arguments explicitly include `--run` or the user clearly asks you to run it now.

If an output path is provided, write the workflow script there. If no output path is provided, propose a sensible path under `docs/workflows/` or return the script in chat if the user asks for chat-only output. Use a `.workflow.js` suffix when writing a reusable script.

The generated workflow script must satisfy `pi-dynamic-workflows` rules:

1. The first statement must be:
   `export const meta = { name: 'short_snake_case', description: 'non-empty description' }`
2. `meta.phases` is optional documentation only. Live progress must be driven by runtime `phase('Name')` calls.
3. Use plain deterministic JavaScript only.
4. Do not use TypeScript syntax, imports, `require`, filesystem APIs, network APIs, `Date.now()`, `new Date()`, or `Math.random()`.
5. Available globals are only `agent`, `parallel`, `pipeline`, `phase`, `log`, `args`, `cwd`, `process.cwd()`, `budget`, and basic JavaScript built-ins.
6. The workflow must call `agent()` at least once.
7. `parallel()` must receive functions, not promises: `await parallel(items.map(item => () => agent(...)))`.
8. Every `agent()` call should include a unique 2-5 word `label`.
9. Failed branches can return `null`; the script must check for nulls before depending on results.
10. Return a compact JSON-serializable object with `ok`, `planPath`, `implementedObjectives`, `skippedObjectives`, `validation`, `changedFiles`, and `risks` when possible.

## Adaptive execution contract

Extract each objective's declared command-layer execution settings when present and emit only the workflow runtime fields `executionProfile`, `model`, `thinkingLevel`, and `mode`. Never emit `tools`, `requiredTools`, raw tool-name allowlists, catalog IDs as agent options, or extension-tool bypasses. A plan may declare catalog requirement IDs as manifest/preflight metadata only: generation must require proof that the installed versioned profile/catalog admits each requirement for the selected mode, and must stop on unknown, unavailable, unclassified, or mode-denied requirements rather than silently dropping them. Valid thinking levels are exactly `off`, `minimal`, `low`, `medium`, `high`, and `xhigh`; an unavailable requested model or unsupported level must fail rather than silently inherit or clamp.

Use `read` for discovery and review, `verify` for deterministic validation (Bash can mutate, so this is not a sandbox), and `write` for owned edits. Mode omission is reserved for explicitly documented legacy discovery and never claims a safe surface. The generated script must not request nested `workflow` access, and skills cannot grant a tool denied by the effective mode. Phase and final reports must include requested/selected settings, catalog preflight results, sorted effective tool names, the tool-policy/environment fingerprint, selection rationale, and any command-owned escalation rationale when actual evidence is available.

Workflow design requirements:

1. Start with a `phase('Extract plan')` subagent that reads the plan and extracts a structured manifest using `opts.schema`. The schema should include:
   - plan title/path
   - execution mode
   - objectives with ID, title, phase, dependencies, files to read, files to change, validation commands, parallel safety, and stop conditions
   - global validation commands
   - global stop conditions
2. Add a `phase('Parallel research')` section that uses `parallel(...)` for read-only research/review of objectives when useful.
3. Add a `phase('Sequential implementation')` section that implements file-changing objectives in dependency order using a sequential `for ... of` loop unless the plan explicitly proves disjoint parallel implementation is safe.
4. Each implementation subagent prompt must include:
   - the plan path
   - objective ID and title
   - dependency/results context from previous objectives
   - files to read/change
   - validation commands
   - stop conditions
   - instructions to inspect `jj status`
   - instruction not to commit unless explicitly asked
5. After each objective, record the result in an array. If a result indicates validation failure, unresolved stop condition, or unsafe scope expansion, stop the loop and return `ok: false` with evidence.
6. Add a `phase('Final validation')` subagent that runs global validation, inspects `jj status`, reviews changed files, and summarizes risks.
7. Add a `phase('Synthesis')` subagent only if useful to produce a final concise implementation report from structured results.

Safety rules:

- Assume workflow subagents share one working directory. Do not generate multiple parallel file-changing agents unless edit scopes are explicitly disjoint and the plan marks them parallel-safe.
- Prefer parallelism for read-only research, independent review, validation analysis, and post-implementation auditing.
- Stop rather than improvise when the plan is missing dependencies, edit scopes, validation, or stop conditions.
- Do not let the workflow commit changes.
- Do not let the workflow silently skip failed validation.

Output behavior:

- If not running: write or print only the workflow script plus a short note explaining how to run it with the `workflow` tool and which `args` to pass.
- If running with `--run`: call the `workflow` tool with the generated raw script and pass `args` containing at least `{ "planPath": "<plan path>" }`. If an output file was requested, write the script before running it.

Recommended reusable script shape:

```js
export const meta = {
  name: 'implement_plan',
  description: 'Implement a workflow-ready Markdown implementation plan',
  phases: [
    { title: 'Extract plan' },
    { title: 'Parallel research' },
    { title: 'Sequential implementation' },
    { title: 'Final validation' },
  ],
}

const planPath = args && args.planPath ? args.planPath : '<PLAN_PATH>'

phase('Extract plan')
const manifest = await agent(
  'Read ' + planPath + ' and extract the Dynamic workflow metadata and Workflow objective manifest. Return only structured data.',
  {
    label: 'extract manifest',
    schema: {
      type: 'object',
      properties: {
        planPath: { type: 'string' },
        executionMode: { type: 'string' },
        objectives: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              phase: { type: 'string' },
              dependsOn: { type: 'array', items: { type: 'string' } },
              filesToRead: { type: 'array', items: { type: 'string' } },
              filesToChange: { type: 'array', items: { type: 'string' } },
              validation: { type: 'array', items: { type: 'string' } },
              parallelSafe: { type: 'boolean' },
              stopConditions: { type: 'array', items: { type: 'string' } },
              executionProfile: { type: 'string' },
              model: { type: 'string' },
              thinkingLevel: { type: 'string', enum: ['off', 'minimal', 'low', 'medium', 'high', 'xhigh'] },
              mode: { type: 'string', enum: ['read', 'verify', 'write'] },
              catalogRequirements: { type: 'array', items: { type: 'string' } },
              catalogAdmission: { type: 'string', enum: ['not-required', 'admitted', 'rejected', 'unverified'] }
            },
            required: ['id', 'title', 'phase', 'dependsOn', 'filesToRead', 'filesToChange', 'validation', 'parallelSafe', 'stopConditions']
          }
        },
        globalValidation: { type: 'array', items: { type: 'string' } },
        globalStopConditions: { type: 'array', items: { type: 'string' } }
      },
      required: ['planPath', 'executionMode', 'objectives', 'globalValidation', 'globalStopConditions']
    }
  }
)

phase('Parallel research')
const research = await parallel(
  manifest.objectives.map(objective => () =>
    agent(
      'Read ' + planPath + ' and research objective ' + objective.id + '. Do not edit files. Summarize relevant context, risks, and implementation advice. Files to read: ' + objective.filesToRead.join(', '),
      { label: 'research ' + objective.id, executionProfile: 'fast-scout', thinkingLevel: 'low', mode: 'read' }
    )
  )
)

phase('Sequential implementation')
const implementedObjectives = []
const skippedObjectives = []
let ok = true

for (let index = 0; index < manifest.objectives.length; index++) {
  const objective = manifest.objectives[index]
  const result = await agent(
    'Implement objective ' + objective.id + ' from plan ' + planPath + '.\n\n' +
      'Title: ' + objective.title + '\n' +
      'Files to read: ' + objective.filesToRead.join(', ') + '\n' +
      'Files to change: ' + objective.filesToChange.join(', ') + '\n' +
      'Validation: ' + objective.validation.join(', ') + '\n' +
      'Stop conditions: ' + objective.stopConditions.join('; ') + '\n\n' +
      'Prior implementation results: ' + JSON.stringify(implementedObjectives, null, 2) + '\n\n' +
      'Relevant research: ' + JSON.stringify(research[index], null, 2) + '\n\n' +
      'Rules: do not commit; inspect jj status after changes; run validation; stop and report if validation fails or scope expands unexpectedly.',
    {
      label: 'implement ' + objective.id,
      executionProfile: objective.executionProfile,
      model: objective.model,
      thinkingLevel: objective.thinkingLevel,
      mode: objective.mode,
      schema: {
        type: 'object',
        properties: {
          objectiveId: { type: 'string' },
          status: { type: 'string', enum: ['completed', 'blocked', 'failed', 'skipped'] },
          summary: { type: 'string' },
          changedFiles: { type: 'array', items: { type: 'string' } },
          validation: { type: 'array', items: { type: 'string' } },
          risks: { type: 'array', items: { type: 'string' } },
          stopReason: { type: 'string' },
          requestedExecution: { type: 'object' },
          effectiveToolNames: { type: 'array', items: { type: 'string' } },
          toolEnvironmentFingerprint: { type: 'string' },
          selectionRationale: { type: 'string' },
          escalationRationale: { type: 'string' }
        },
        required: ['objectiveId', 'status', 'summary', 'changedFiles', 'validation', 'risks']
      }
    }
  )

  if (result === null || result.status === 'failed' || result.status === 'blocked') {
    ok = false
    skippedObjectives.push(objective.id)
    implementedObjectives.push(result)
    break
  }

  implementedObjectives.push(result)
}

phase('Final validation')
const finalValidation = await agent(
  'Run final validation for plan ' + planPath + '. Commands: ' + manifest.globalValidation.join(', ') + '. Inspect jj status, review changed files, and summarize remaining risks. Do not commit.',
  {
    label: 'final validation',
    executionProfile: 'test-validation',
    thinkingLevel: 'low',
    mode: 'verify',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['passed', 'failed', 'blocked'] },
        evidence: { type: 'array', items: { type: 'string' } },
        changedFiles: { type: 'array', items: { type: 'string' } },
        risks: { type: 'array', items: { type: 'string' } }
      },
      required: ['status', 'evidence', 'changedFiles', 'risks']
    }
  }
)

return {
  ok: ok && finalValidation && finalValidation.status === 'passed',
  planPath,
  implementedObjectives,
  skippedObjectives,
  validation: finalValidation,
  changedFiles: finalValidation ? finalValidation.changedFiles : [],
  risks: finalValidation ? finalValidation.risks : ['final validation did not complete'],
}
```

When adapting the script, prefer concrete prompts and paths from the actual plan over generic placeholders.
