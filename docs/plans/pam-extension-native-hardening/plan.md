# PAM Extension Native Hardening Plan

```json
{
  "schemaVersion": "1.0.0",
  "artifactType": "implementationPlan",
  "artifactId": "plan-pam-extension-native-hardening",
  "runId": "pam-extension-native-hardening-2026-05-14",
  "producedBy": "planner",
  "generatedAt": "2026-05-15T00:00:00.000Z",
  "repoSnapshot": {
    "cwd": "/Users/oneopane/.pi",
    "sourceScope": "narrow inspection only; no broad reconnaissance",
    "pamFilesObserved": [
      "~/.pi/agent/extensions/pam/index.ts",
      "~/.pi/agent/extensions/pam/package.json",
      "~/.pi/agent/extensions/pam/README.md",
      "~/.pi/agent/extensions/pam/schemas/pam-artifacts.schema.json",
      "~/.pi/agent/extensions/pam/src/agentDefinitions.ts",
      "~/.pi/agent/extensions/pam/src/artifactLinter.ts",
      "~/.pi/agent/extensions/pam/src/audit.ts",
      "~/.pi/agent/extensions/pam/src/cli.ts",
      "~/.pi/agent/extensions/pam/src/inquiry.ts",
      "~/.pi/agent/extensions/pam/src/learning.ts",
      "~/.pi/agent/extensions/pam/src/piAdapter.ts",
      "~/.pi/agent/extensions/pam/src/piJsonEvents.ts",
      "~/.pi/agent/extensions/pam/src/reports.ts",
      "~/.pi/agent/extensions/pam/src/selftest.ts",
      "~/.pi/agent/extensions/pam/src/session-search.ts",
      "~/.pi/agent/extensions/pam/src/sessionParser.ts",
      "~/.pi/agent/extensions/pam/src/store.ts",
      "~/.pi/agent/extensions/pam/src/types.ts"
    ],
    "piDocsReferenced": [
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/commands.ts",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/dynamic-tools.ts",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/permission-gate.ts",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/status-line.ts",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/custom-footer.ts",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/message-renderer.ts",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/reload-runtime.ts",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/send-user-message.ts",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/subagent/index.ts",
      "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/sdk/"
    ]
  },
  "inputs": {
    "userObjectives": [
      "Pi-native commands/tools/UI",
      "service-layer refactor shared by CLI and extension",
      "SDK-backed dispatch instead of shelling out to pi/Bun for normal operation",
      "lifecycle telemetry/policy gates",
      "formal YAML orchestration schema",
      "artifact-safe APIs",
      "better UI/UX/status/widgets",
      "keep CLI as compatibility/dev/debug surface",
      "Migrate from pi-minimal-subagent to PAM-native subagent orchestration",
      "Expose durable PAM run/task/artifact/evidence records for subagent dispatch",
      "Eventually remove or hide pi-minimal-subagent after compatibility validation"
    ],
    "constraints": [
      "Use Pi minimal subagent planner role",
      "Write plan artifact to docs/plans/pam-extension-native-hardening/plan.md",
      "Do not edit source code",
      "Do not do broad repo reconnaissance unless necessary",
      "Incorporate proposal from /Users/oneopane/.pi/temp_data.md",
      "Merge subagent migration into this existing plan; do not create a separate roadmap"
    ]
  },
  "status": "ready_for_worker",
  "nextHandoff": {
    "suggestedAgent": "worker",
    "instructions": "Implement incrementally by phase. Preserve CLI compatibility as a dev/debug surface, but move normal extension operation to Pi extension APIs and SDK runtime services. Treat pi-minimal-subagent as a legacy dispatch surface to inventory, wrap, shadow-test, deprecate, and remove/hide through PAM-native orchestration."
  },
  "requirements": [
    {
      "id": "R1",
      "requirement": "Expose PAM operations through Pi-native extension commands, tools, status, widgets, notifications, and renderers rather than primarily through Bun CLI calls.",
      "source": "user request; docs/extensions.md extension capabilities",
      "acceptanceCriteria": [
        "Normal interactive PAM workflows can be invoked through registered Pi commands/tools",
        "User-visible progress and errors use ctx.ui notify/status/widget/custom rendering where appropriate"
      ]
    },
    {
      "id": "R2",
      "requirement": "Refactor core PAM behavior into a service layer shared by CLI and extension entrypoints.",
      "source": "user request; observed split between index.ts command handlers and src/cli.ts handlers",
      "acceptanceCriteria": [
        "Business logic is callable without parsing argv strings",
        "CLI and extension invoke the same typed service functions"
      ]
    },
    {
      "id": "R3",
      "requirement": "Replace normal dispatch shell-outs to pi/Bun with SDK-backed AgentSessionRuntime or AgentSession dispatch.",
      "source": "user request; docs/sdk.md createAgentSessionRuntime; observed src/piAdapter.ts spawn(piBin,...)",
      "acceptanceCriteria": [
        "Normal mesh dispatch uses SDK APIs in-process",
        "Shell dispatch remains only as explicit compatibility/debug fallback"
      ]
    },
    {
      "id": "R4",
      "requirement": "Add lifecycle telemetry and policy gates using Pi extension events.",
      "source": "user request; docs/extensions.md lifecycle/tool events; observed index.ts telemetry hooks",
      "acceptanceCriteria": [
        "Policy gate decisions are recorded with causality",
        "Blocked tool/dispatch/session operations surface clear UI messages and durable events"
      ]
    },
    {
      "id": "R5",
      "requirement": "Define and validate a formal YAML orchestration schema for agents, tasks, policies, artifacts, and runs.",
      "source": "user request",
      "acceptanceCriteria": [
        "YAML schema has versioned types and JSON Schema or equivalent validation",
        "Importer reports actionable validation errors"
      ]
    },
    {
      "id": "R6",
      "requirement": "Provide artifact-safe APIs for linking, attaching, redacting, hashing, reading, and exposing artifacts to agents.",
      "source": "user request; existing pam-artifacts.schema.json and store artifact methods",
      "acceptanceCriteria": [
        "APIs avoid raw sensitive payload persistence by default",
        "Artifact metadata includes hashes, policy decisions, provenance, and bounded excerpts"
      ]
    },
    {
      "id": "R7",
      "requirement": "Improve UX with status lines/widgets for run state, queue state, active gates, and recent annotations; keep CLI for compatibility/dev/debug.",
      "source": "user request; docs/extensions.md ctx.ui.setStatus/setWidget/custom UI",
      "acceptanceCriteria": [
        "Interactive Pi shows current PAM state without running external CLI",
        "CLI commands still work for scripts and debugging"
      ]
    },
    {
      "id": "R8",
      "requirement": "Migrate subagent orchestration from pi-minimal-subagent to PAM-native extension dispatch and eventually remove or hide pi-minimal-subagent as a normal workflow surface.",
      "source": "/Users/oneopane/.pi/temp_data.md proposal; existing R3/D2 native dispatch direction",
      "acceptanceCriteria": [
        "PAM exposes a native pam_run_agent or equivalent dispatch tool/service for scout, worker, validator, oracle, planner, researcher, reviewer, and other configured agents.",
        "Existing pi-minimal-subagent input/output/runtime/failure behavior is inventoried and mapped to a documented compatibility contract.",
        "PAM dispatch records durable runId/taskId/status/artifact/evidence/log events through PAM store/event models rather than ad hoc subprocess output.",
        "Agent prompts, extension guidance, and orchestration docs prefer PAM-native dispatch tools such as pam_run_agent, with richer operations planned for pam_run_parallel, pam_chain_agents, and pam_validate_work.",
        "pi-minimal-subagent is removed, hidden, or retained only behind an explicit legacy fallback after shadow validation succeeds."
      ]
    }
  ],
  "decisions": [
    {
      "id": "D1",
      "decision": "The Pi extension is the primary product surface; CLI is compatibility/dev/debug only.",
      "source": "user request",
      "reversible": "partial",
      "notes": "Do not remove CLI in this hardening effort; route CLI through services."
    },
    {
      "id": "D2",
      "decision": "Normal subagent/mesh dispatch should use @earendil-works/pi-coding-agent SDK runtime APIs, not child_process spawn of pi.",
      "source": "docs/sdk.md; user request",
      "reversible": "yes",
      "notes": "Keep shell adapter behind an explicit compatibility flag for debugging and regression comparison."
    },
    {
      "id": "D3",
      "decision": "Use TypeBox/JSON-schema-style validation for Pi tools and use YAML schema validation at the orchestration boundary.",
      "source": "docs/extensions.md custom tools; user request formal YAML schema",
      "reversible": "yes",
      "notes": "Avoid accepting untyped argv-like blobs in extension code."
    },
    {
      "id": "D4",
      "decision": "Telemetry must be artifact-safe and ledgerized: intent, evidence, action, verification/gap should be linked without storing raw stdout/stderr or sensitive artifact bodies by default.",
      "source": "user request; observed piAdapter redactedDispatchResult pattern",
      "reversible": "partial",
      "notes": "This preserves current safety intent while broadening it to SDK dispatch and UI actions."
    },
    {
      "id": "D5",
      "decision": "PAM-native subagent orchestration should not merely clone pi-minimal-subagent; it should add durable IDs, schema-versioned events, artifact links, validation loops, parallel/chain orchestration, evidence refs, bounded context packets, and operator-visible status.",
      "source": "/Users/oneopane/.pi/temp_data.md proposal",
      "reversible": "partial",
      "notes": "Compatibility comes first, but the final design should look PAM-native rather than preserving legacy subprocess semantics as the product model."
    }
  ],
  "legacyCompatibilityAssessment": {
    "summary": "This is a refactor/API-flow change with CLI, shell dispatch, and pi-minimal-subagent legacy paths. Compatibility is required temporarily for existing workflows and shadow validation, but normal subagent orchestration should become PAM-native.",
    "items": [
      {
        "id": "LEGACY-1",
        "kind": "command-payload",
        "oldPathOrArtifact": "~/.pi/agent/extensions/pam/src/cli.ts argv handlers",
        "replacedBy": "R2 service layer",
        "compatibilityRequired": true,
        "oldDataCanBreakOrDiscard": false,
        "migrationRequired": "yes",
        "disposition": "retain-temporarily",
        "ownerPhase": "Phase 1",
        "rationale": "CLI remains compatibility/dev/debug surface, but handlers should delegate to typed services."
      },
      {
        "id": "LEGACY-2",
        "kind": "fallback",
        "oldPathOrArtifact": "~/.pi/agent/extensions/pam/src/piAdapter.ts child_process spawn(piBin,args)",
        "replacedBy": "R3 SDK dispatch service",
        "compatibilityRequired": true,
        "oldDataCanBreakOrDiscard": false,
        "migrationRequired": "yes",
        "disposition": "retain-temporarily",
        "ownerPhase": "Phase 2",
        "rationale": "Shelling out is useful for debugging and isolation but should not be normal operation."
      },
      {
        "id": "LEGACY-3",
        "kind": "api-field",
        "oldPathOrArtifact": "stringly slash command args in ~/.pi/agent/extensions/pam/index.ts",
        "replacedBy": "typed command/tool schemas and service request objects",
        "compatibilityRequired": true,
        "oldDataCanBreakOrDiscard": false,
        "migrationRequired": "yes",
        "disposition": "retain-temporarily",
        "ownerPhase": "Phase 1",
        "rationale": "Existing user command forms should continue while native UI/tools are added."
      },
      {
        "id": "LEGACY-4",
        "kind": "tool",
        "oldPathOrArtifact": "pi-minimal-subagent tool and current subagent(agent, task, ...) workflow surface",
        "replacedBy": "R8 PAM-native subagent dispatch tools/services such as pam_run_agent, pam_run_parallel, pam_chain_agents, and pam_validate_work",
        "compatibilityRequired": true,
        "oldDataCanBreakOrDiscard": false,
        "migrationRequired": "yes",
        "disposition": "retain-temporarily",
        "ownerPhase": "Phase 2",
        "rationale": "Current scout/worker/validator/oracle/planner workflows may depend on pi-minimal-subagent behavior. Inventory and compatibility mapping are needed before defaulting to PAM-native dispatch."
      }
    ],
    "deprecations": [
      {
        "id": "DEPRECATE-1",
        "legacyIds": [
          "LEGACY-2"
        ],
        "decision": "retain-with-compatibility",
        "compatibilityContract": "temporary dev/debug fallback behind explicit option such as dispatchBackend=shell or PAM_DISPATCH_BACKEND=shell",
        "expiresOrCleanupPhase": "Phase 4",
        "rationale": "Allows side-by-side validation of SDK dispatch before demoting shell adapter to debug-only."
      },
      {
        "id": "DEPRECATE-2",
        "legacyIds": [
          "LEGACY-1",
          "LEGACY-3"
        ],
        "decision": "migrate",
        "compatibilityContract": "CLI and old slash args continue but are parsed into typed service calls",
        "expiresOrCleanupPhase": "none",
        "rationale": "CLI is intentionally retained, but implementation should not fork behavior."
      },
      {
        "id": "DEPRECATE-3",
        "legacyIds": [
          "LEGACY-4"
        ],
        "decision": "migrate",
        "compatibilityContract": "temporary compatibility wrapper or explicit legacy backend during inventory/shadow mode; normal guidance and defaults move to PAM-native dispatch after validation",
        "expiresOrCleanupPhase": "Phase 4",
        "rationale": "Allows existing subagent workflows to keep working while PAM dispatch proves parity and records richer durable orchestration state."
      }
    ],
    "cleanupTasks": [
      {
        "id": "CLEANUP-1",
        "legacyIds": [
          "LEGACY-1",
          "LEGACY-3"
        ],
        "cleanupTask": "Remove duplicated command/business logic after CLI and extension both delegate to service APIs.",
        "targetPhase": "Phase 1",
        "blocksCleanFinalDesign": true
      },
      {
        "id": "CLEANUP-2",
        "legacyIds": [
          "LEGACY-2"
        ],
        "cleanupTask": "Move spawn-based dispatch behind explicit compatibility/debug backend and ensure normal config defaults to SDK.",
        "targetPhase": "Phase 2",
        "blocksCleanFinalDesign": true
      },
      {
        "id": "CLEANUP-3",
        "legacyIds": [
          "LEGACY-4"
        ],
        "cleanupTask": "Remove or hide pi-minimal-subagent registration, prompt references, docs, tests, and fallback paths after PAM-native dispatch is validated; add migration notes from old usage to pam_run_agent.",
        "targetPhase": "Phase 4",
        "blocksCleanFinalDesign": true
      }
    ]
  },
  "phaseBoundaries": [
    {
      "id": "R2",
      "intendedPhase": "Phase 1",
      "rationale": "Service layer is prerequisite for safe native extension and CLI parity.",
      "deferralRisk": "high"
    },
    {
      "id": "CLEANUP-1",
      "intendedPhase": "Phase 1",
      "rationale": "Avoid maintaining two divergent implementations.",
      "deferralRisk": "high"
    },
    {
      "id": "R3",
      "intendedPhase": "Phase 2",
      "rationale": "SDK dispatch depends on service boundaries and test harnesses.",
      "deferralRisk": "high"
    },
    {
      "id": "CLEANUP-2",
      "intendedPhase": "Phase 2",
      "rationale": "Shell adapter should be demoted as SDK dispatch lands.",
      "deferralRisk": "medium"
    },
    {
      "id": "R1",
      "intendedPhase": "Phase 3",
      "rationale": "Native surfaces can be completed once service and dispatch APIs are typed.",
      "deferralRisk": "medium"
    },
    {
      "id": "R4",
      "intendedPhase": "Phase 3",
      "rationale": "Policy gates and telemetry integrate with native events and dispatch.",
      "deferralRisk": "high"
    },
    {
      "id": "R5",
      "intendedPhase": "Phase 4",
      "rationale": "Schema stabilization should follow service API stabilization.",
      "deferralRisk": "medium"
    },
    {
      "id": "R6",
      "intendedPhase": "Phase 4",
      "rationale": "Artifact safety spans schema, store, tools, and dispatch attachments.",
      "deferralRisk": "high"
    },
    {
      "id": "R7",
      "intendedPhase": "Phase 5",
      "rationale": "Polish UI after functional native surfaces and telemetry are reliable.",
      "deferralRisk": "low"
    },
    {
      "id": "R8",
      "intendedPhase": "Phase 2",
      "rationale": "Subagent migration is a concrete SDK/PAM dispatch case and should land with native dispatch inventory, API, compatibility wrapper, and shadow mode.",
      "deferralRisk": "high"
    },
    {
      "id": "CLEANUP-3",
      "intendedPhase": "Phase 4",
      "rationale": "Removal/hiding of pi-minimal-subagent should wait until compatibility and shadow validation have passed, then be cleaned before final docs polish.",
      "deferralRisk": "medium"
    }
  ],
  "implementationSteps": [
    {
      "id": "P1",
      "phase": "Phase 1 - Service layer extraction",
      "step": "Create typed service modules for agent, task, run, audit, report, learning, inquiry, artifact, and session-search operations. Move logic out of index.ts command handlers and cli.ts argv handlers into service functions with explicit request/response types.",
      "filesOrModules": [
        "src/services/*.ts",
        "src/types.ts",
        "src/store.ts",
        "index.ts",
        "src/cli.ts"
      ],
      "covers": [
        "R2",
        "D1",
        "D3"
      ],
      "legacyCleanupLinks": [
        "LEGACY-1",
        "LEGACY-3",
        "DEPRECATE-2",
        "CLEANUP-1"
      ],
      "dependsOn": [],
      "risk": "medium"
    },
    {
      "id": "P2",
      "phase": "Phase 1 - Service layer extraction",
      "step": "Add service-level tests or selftests that invoke services directly without Bun.argv or Pi command contexts; include parity checks for representative CLI commands and extension commands.",
      "filesOrModules": [
        "src/selftest.ts",
        "package.json",
        "src/services/*.test.ts"
      ],
      "covers": [
        "R2"
      ],
      "legacyCleanupLinks": [
        "CLEANUP-1"
      ],
      "dependsOn": [
        "P1"
      ],
      "risk": "medium"
    },
    {
      "id": "P3",
      "phase": "Phase 2 - SDK dispatch",
      "step": "Implement an SDK dispatch backend using createAgentSessionRuntime/createAgentSessionFromServices or createAgentSession where replacement is not needed. Model dispatch results after current PiDispatchResult but populate from AgentSession events rather than stdout/stderr.",
      "filesOrModules": [
        "src/piAdapter.ts",
        "src/sdkDispatch.ts",
        "src/piJsonEvents.ts",
        "src/types.ts"
      ],
      "covers": [
        "R3",
        "D2",
        "D4"
      ],
      "legacyCleanupLinks": [
        "LEGACY-2",
        "DEPRECATE-1"
      ],
      "dependsOn": [
        "P1"
      ],
      "risk": "high"
    },
    {
      "id": "P4",
      "phase": "Phase 2 - SDK dispatch",
      "step": "Add backend selection policy: default sdk for normal extension/service operation; shell only via explicit compatibility/debug option. Ensure shell backend emits deprecation telemetry when used.",
      "filesOrModules": [
        "src/piAdapter.ts",
        "src/types.ts",
        "src/store.ts",
        "src/cli.ts"
      ],
      "covers": [
        "R3",
        "D1",
        "D2"
      ],
      "legacyCleanupLinks": [
        "LEGACY-2",
        "DEPRECATE-1",
        "CLEANUP-2"
      ],
      "dependsOn": [
        "P3"
      ],
      "risk": "medium"
    },
    {
      "id": "P5",
      "phase": "Phase 3 - Native extension surfaces and gates",
      "step": "Replace stringly command internals with Pi-native commands/tools using TypeBox schemas, promptSnippet, promptGuidelines, and prepareArguments only where compatibility is required. Add commands for status, queue, run show, dispatch, audit, artifact, schema validate, and UI dashboard entrypoints.",
      "filesOrModules": [
        "index.ts",
        "src/services/*.ts",
        "src/types.ts"
      ],
      "covers": [
        "R1",
        "R7",
        "D3"
      ],
      "legacyCleanupLinks": [
        "LEGACY-3",
        "DEPRECATE-2"
      ],
      "dependsOn": [
        "P1",
        "P3"
      ],
      "risk": "medium"
    },
    {
      "id": "P6",
      "phase": "Phase 3 - Native extension surfaces and gates",
      "step": "Implement policy gates using Pi lifecycle/tool events: tool_call blocking for unsafe operations, session_start/session_shutdown bookkeeping, agent/turn/tool telemetry, and policy decisions with notify/status feedback.",
      "filesOrModules": [
        "index.ts",
        "src/policy.ts",
        "src/audit.ts",
        "src/store.ts"
      ],
      "covers": [
        "R4",
        "D4"
      ],
      "legacyCleanupLinks": [],
      "dependsOn": [
        "P1"
      ],
      "risk": "high"
    },
    {
      "id": "P7",
      "phase": "Phase 4 - Schemas and artifact-safe APIs",
      "step": "Define versioned YAML orchestration schema and validation pipeline for agent definitions, runs, tasks, execution policies, artifact references, attachments, and gates. Generate/maintain JSON Schema where useful.",
      "filesOrModules": [
        "schemas/*.schema.json",
        "src/orchestrationSchema.ts",
        "src/agentDefinitions.ts",
        "src/types.ts",
        "README.md"
      ],
      "covers": [
        "R5",
        "D3"
      ],
      "legacyCleanupLinks": [],
      "dependsOn": [
        "P1"
      ],
      "risk": "medium"
    },
    {
      "id": "P8",
      "phase": "Phase 4 - Schemas and artifact-safe APIs",
      "step": "Harden artifact APIs: bounded reads/excerpts, redaction modes, sha256 verification, mime/type checks, policy decisions, provenance links, and safe tool result details. Align with pam-artifacts.schema.json.",
      "filesOrModules": [
        "schemas/pam-artifacts.schema.json",
        "src/store.ts",
        "src/artifactLinter.ts",
        "src/services/artifacts.ts",
        "index.ts"
      ],
      "covers": [
        "R6",
        "D4"
      ],
      "legacyCleanupLinks": [],
      "dependsOn": [
        "P1",
        "P7"
      ],
      "risk": "high"
    },
    {
      "id": "P9",
      "phase": "Phase 5 - UX polish and docs",
      "step": "Add status/widgets/custom message renderers for active run, queue counts, recent failures, gate state, SDK/shell backend, and learning/protocol annotations. Keep non-UI behavior safe when ctx.hasUI is false.",
      "filesOrModules": [
        "index.ts",
        "src/reports.ts",
        "src/services/status.ts"
      ],
      "covers": [
        "R1",
        "R7"
      ],
      "legacyCleanupLinks": [],
      "dependsOn": [
        "P5",
        "P6"
      ],
      "risk": "medium"
    },
    {
      "id": "P10",
      "phase": "Phase 5 - UX polish and docs",
      "step": "Update README/runbooks to document Pi-native workflows first, SDK dispatch default, shell compatibility/debug fallback, YAML schemas, policy gates, artifact safety, and validation commands.",
      "filesOrModules": [
        "README.md",
        "docs/plans/pam-extension-native-hardening/*",
        "package.json"
      ],
      "covers": [
        "R7",
        "D1",
        "D2"
      ],
      "legacyCleanupLinks": [
        "DEPRECATE-1",
        "DEPRECATE-2"
      ],
      "dependsOn": [
        "P3",
        "P5",
        "P7",
        "P8",
        "P9"
      ],
      "risk": "low"
    },
    {
      "id": "P3A",
      "phase": "Phase 2 - SDK dispatch",
      "step": "Inventory pi-minimal-subagent compatibility contract: accepted inputs (agent, task, cwd, model, context, timeout), outputs (text/structured result/report path/status), runtime semantics (Pi spawning, cwd isolation, agent definition loading, session lineage), and failure behavior (timeout, unknown agent, tool crash, model error).",
      "filesOrModules": [
        "pi-minimal-subagent implementation/docs where registered",
        "src/piAdapter.ts",
        "src/types.ts",
        "README.md"
      ],
      "covers": [
        "R8",
        "D2"
      ],
      "legacyCleanupLinks": [
        "LEGACY-4",
        "DEPRECATE-3"
      ],
      "dependsOn": [
        "P1"
      ],
      "risk": "medium"
    },
    {
      "id": "P4A",
      "phase": "Phase 2 - SDK dispatch",
      "step": "Implement PAM-native runAgent service and pam_run_agent tool shape with agent, task, cwd, context, mode, timeoutMs, and artifacts inputs; return runId, taskId, agent, status, summary, reportPath, evidence refs, and redacted logs backed by PAM store/events/artifacts. Add a temporary compatibility wrapper that routes pi-minimal-subagent semantics through the PAM service where possible.",
      "filesOrModules": [
        "src/services/dispatch.ts",
        "src/sdkDispatch.ts",
        "src/types.ts",
        "index.ts",
        "src/store.ts"
      ],
      "covers": [
        "R3",
        "R8",
        "D2",
        "D4",
        "D5"
      ],
      "legacyCleanupLinks": [
        "LEGACY-2",
        "LEGACY-4",
        "DEPRECATE-1",
        "DEPRECATE-3",
        "CLEANUP-2"
      ],
      "dependsOn": [
        "P3",
        "P3A"
      ],
      "risk": "high"
    },
    {
      "id": "P7A",
      "phase": "Phase 4 - Schemas and artifact-safe APIs",
      "step": "Add orchestration schema entries and typed service APIs for richer PAM-native operations: pam_run_parallel, pam_chain_agents, and pam_validate_work with max-iteration policy, evidence refs, bounded context packets, and artifact-safe report links.",
      "filesOrModules": [
        "schemas/*.schema.json",
        "src/orchestrationSchema.ts",
        "src/services/dispatch.ts",
        "src/types.ts",
        "index.ts"
      ],
      "covers": [
        "R5",
        "R6",
        "R8",
        "D5"
      ],
      "legacyCleanupLinks": [
        "LEGACY-4",
        "DEPRECATE-3"
      ],
      "dependsOn": [
        "P4A",
        "P7",
        "P8"
      ],
      "risk": "medium"
    },
    {
      "id": "P10A",
      "phase": "Phase 4 - Schemas and artifact-safe APIs",
      "step": "After shadow validation, remove or hide pi-minimal-subagent as a normal workflow: update agent prompts/guidance to prefer pam_run_agent and related PAM tools, remove old prompt references, make any retained fallback require an explicit legacy/backend flag, and document old-to-new migration examples.",
      "filesOrModules": [
        "~/.pi/agent/agents/*.md",
        "README.md",
        "index.ts",
        "package/config registration for pi-minimal-subagent",
        "docs/plans/pam-extension-native-hardening/plan.md"
      ],
      "covers": [
        "R8",
        "D1",
        "D2",
        "D5"
      ],
      "legacyCleanupLinks": [
        "LEGACY-4",
        "DEPRECATE-3",
        "CLEANUP-3"
      ],
      "dependsOn": [
        "P4A",
        "P7A"
      ],
      "risk": "medium"
    }
  ],
  "deferredLaterPhaseWork": [
    {
      "id": "DEF-1",
      "deferredRequirementOrWork": "Full custom TUI dashboard with complex keyboard navigation via ctx.ui.custom",
      "targetPhase": "Post-Phase 5",
      "reasonDeferred": "Status/widgets and renderers satisfy hardening UX without making the first implementation too large.",
      "currentPhaseCompatibilityNote": "Design service APIs so a later dashboard can consume status snapshots without new business logic."
    },
    {
      "id": "DEF-2",
      "deferredRequirementOrWork": "Remote or distributed multi-process mesh execution beyond local SDK runtime",
      "targetPhase": "Post-Phase 5",
      "reasonDeferred": "Current objective is Pi-native local extension hardening; remote execution changes trust and artifact boundaries.",
      "currentPhaseCompatibilityNote": "Keep dispatch backend interface explicit so future remote backend can be added without reviving shell as default."
    },
    {
      "id": "DEF-3",
      "deferredRequirementOrWork": "Remote/distributed or non-local subagent mesh execution for PAM-native orchestration",
      "targetPhase": "Post-Phase 5",
      "reasonDeferred": "The migration targets local extension-native orchestration first; remote execution changes trust, artifact, and policy boundaries.",
      "currentPhaseCompatibilityNote": "Keep PAM dispatch backend interfaces explicit and schema-versioned so future remote backends do not require restoring pi-minimal-subagent as default."
    }
  ],
  "validationPlan": [
    {
      "id": "V1",
      "check": "Typecheck/package validation for extension and services.",
      "commandOrStaticCheck": "cd ~/.pi/agent/extensions/pam && bun test || bun run typecheck || npm test (use available package scripts)",
      "covers": [
        "R2",
        "R5",
        "R6"
      ]
    },
    {
      "id": "V2",
      "check": "Service parity checks: representative CLI and extension service requests produce equivalent store mutations/results.",
      "commandOrStaticCheck": "Run selftest/parity suite after P1/P2.",
      "covers": [
        "R2",
        "D1"
      ]
    },
    {
      "id": "V3",
      "check": "SDK dispatch smoke test: dispatch a minimal read-only task without spawning pi; verify AgentSession events and mesh events are recorded.",
      "commandOrStaticCheck": "Run SDK backend selftest with shell backend disabled.",
      "covers": [
        "R3",
        "D2",
        "CLEANUP-2"
      ]
    },
    {
      "id": "V4",
      "check": "Shell compatibility test: explicit shell backend still works and records compatibility/deprecation telemetry.",
      "commandOrStaticCheck": "Run dispatch with dispatchBackend=shell or equivalent explicit flag.",
      "covers": [
        "DEPRECATE-1",
        "LEGACY-2"
      ]
    },
    {
      "id": "V5",
      "check": "Policy gates block a known disallowed operation and allow a known safe operation, with UI-safe notification and durable event.",
      "commandOrStaticCheck": "Unit/integration test around tool_call gate handlers or extension harness.",
      "covers": [
        "R4"
      ]
    },
    {
      "id": "V6",
      "check": "YAML orchestration schema accepts valid examples and rejects malformed/missing fields with actionable diagnostics.",
      "commandOrStaticCheck": "Run schema validation fixtures.",
      "covers": [
        "R5"
      ]
    },
    {
      "id": "V7",
      "check": "Artifact APIs do not persist raw sensitive contents by default; hashes/provenance/bounded excerpts are present.",
      "commandOrStaticCheck": "Inspect store events/artifact records from artifact fixture tests.",
      "covers": [
        "R6",
        "D4"
      ]
    },
    {
      "id": "V8",
      "check": "Interactive Pi UX smoke: /pam status, widgets/status line, and representative tools render without errors; non-UI mode degrades gracefully.",
      "commandOrStaticCheck": "Manual Pi /reload and command smoke, plus print/RPC mode smoke where practical.",
      "covers": [
        "R1",
        "R7"
      ]
    },
    {
      "id": "V9",
      "check": "pi-minimal-subagent contract inventory is complete and mapped to PAM-native request/response/failure semantics.",
      "commandOrStaticCheck": "Static review of inventory document or tests covering input/output/runtime/failure cases.",
      "covers": [
        "R8",
        "LEGACY-4"
      ]
    },
    {
      "id": "V10",
      "check": "pam_run_agent smoke tests cover scout, worker, validator, oracle, and an unknown-agent/timeout failure path, recording durable run/task/status/evidence/artifact events.",
      "commandOrStaticCheck": "Run PAM dispatch selftest with legacy backend disabled where practical.",
      "covers": [
        "R8",
        "D5"
      ]
    },
    {
      "id": "V11",
      "check": "Shadow mode comparison for scout\u2192worker\u2192validator, oracle-only, planner\u2192worker\u2192validator, parallel workers, and worker/validator retry loop records latency, output quality, missing context, artifact correctness, and failure behavior.",
      "commandOrStaticCheck": "Run shadow validation fixture suite against PAM and legacy subagent backend; inspect comparison report.",
      "covers": [
        "R8",
        "DEPRECATE-3"
      ]
    },
    {
      "id": "V12",
      "check": "Agent prompts/docs no longer prefer pi-minimal-subagent; any remaining legacy fallback is explicit and emits deprecation telemetry.",
      "commandOrStaticCheck": "Search for pi-minimal-subagent/subagent guidance and verify migration notes point to pam_run_agent or richer PAM tools.",
      "covers": [
        "R8",
        "CLEANUP-3"
      ]
    }
  ],
  "risks": [
    {
      "risk": "SDK runtime lifecycle differs from child process isolation; stale context/session objects may cause bugs during new/resume/fork flows.",
      "impact": "high",
      "mitigation": "Follow sdk.md runtime replacement guidance; re-subscribe after replacement; do not reuse stale ctx/sessionManager objects.",
      "relatedIds": [
        "R3",
        "P3"
      ]
    },
    {
      "risk": "Refactor may break existing CLI scripts.",
      "impact": "medium",
      "mitigation": "Keep CLI syntax, add parity tests, route through services without removing command names.",
      "relatedIds": [
        "R2",
        "LEGACY-1",
        "P1",
        "P2"
      ]
    },
    {
      "risk": "Policy gates may block legitimate tools or become noisy.",
      "impact": "medium",
      "mitigation": "Start with explicit policies, clear reasons, audit events, and allowlist overrides.",
      "relatedIds": [
        "R4",
        "P6"
      ]
    },
    {
      "risk": "Artifact-safe API hardening may be bypassed by legacy direct store writes.",
      "impact": "high",
      "mitigation": "Centralize artifact writes in services and audit direct store usage during review.",
      "relatedIds": [
        "R6",
        "P8"
      ]
    },
    {
      "risk": "PAM-native dispatch may miss implicit context, cwd, model, timeout, or session lineage behavior users rely on from pi-minimal-subagent.",
      "impact": "high",
      "mitigation": "Inventory the compatibility contract before implementation, add shadow-mode comparisons for common workflows, and keep a temporary explicit legacy backend until parity gaps are resolved.",
      "relatedIds": [
        "R8",
        "P3A",
        "P4A",
        "V9",
        "V11"
      ]
    },
    {
      "risk": "Compatibility wrapper could fossilize legacy pi-minimal-subagent semantics and prevent a clean PAM-native orchestration design.",
      "impact": "medium",
      "mitigation": "Treat compatibility as temporary through DEPRECATE-3/CLEANUP-3 and make richer durable IDs, evidence refs, schemas, and status the canonical PAM API.",
      "relatedIds": [
        "D5",
        "LEGACY-4",
        "P7A",
        "P10A"
      ]
    }
  ],
  "definitionOfDone": [
    "R1 satisfied by P5/P9 and verified by V8.",
    "R2 satisfied by P1/P2 and verified by V1/V2.",
    "R3 satisfied by P3/P4 and verified by V3/V4.",
    "R4 satisfied by P6 and verified by V5.",
    "R5 satisfied by P7 and verified by V6.",
    "R6 satisfied by P8 and verified by V7.",
    "R7 satisfied by P9/P10 and verified by V8.",
    "Shell dispatch is not the default normal operation path; CLI remains available for compatibility/dev/debug.",
    "No duplicated business logic remains between CLI and extension command handlers except thin parsing/adaptation layers.",
    "R8 satisfied by P3A/P4A/P7A/P10A and verified by V9/V10/V11/V12.",
    "pi-minimal-subagent is not the default or preferred normal orchestration path; any retained fallback is explicit, documented, and telemetry-visible."
  ],
  "planLinterChecklist": {
    "everyRequirementHasSourcePhaseAcceptance": true,
    "currentPhaseRequirementsMapToSteps": true,
    "currentPhaseStepsHaveFilesRiskValidation": true,
    "noImplicitCurrentPhaseDeferral": true,
    "deferredItemsHaveTargetPhaseRationaleCompatibilityNote": true,
    "legacyCompatibilityAssessmentPresent": true,
    "legacyItemsHaveRequiredFields": true,
    "retainedLegacyMapsToDeprecateOrCleanup": true,
    "cleanupIncludedOrJustified": true
  }
}
```


## Human Summary

Objective: harden `~/.pi/agent/extensions/pam/` so the extension is Pi-native first, SDK-backed for normal dispatch, service-layered for CLI/extension parity, artifact-safe, and visibly useful in Pi UI. This plan now explicitly includes staged migration from `pi-minimal-subagent` to PAM-native subagent orchestration: inventory compatibility, add `pam_run_agent`, shadow-validate common workflows, introduce richer orchestration, then remove or hide the legacy tool as the normal path.

Suggested next agent: `worker`.
