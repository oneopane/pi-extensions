Plan
This is a concrete refactor plan for agent/extensions/pam/. It is intentionally explicit: every file listed below is expected to be touched, and each item says exactly what to do to it.
Rules For This Refactor
1. Preserve the public SDK shape unless explicitly noted.
2. Keep index.ts as the single extension entrypoint.
3. Keep src/services.ts and src/sdk.ts as compatibility barrels.
4. Do not change persisted schema fields unless the step below explicitly says to.
5. Do not switch storage engines; keep file-backed storage.
6. Land the work in phases in this order:
   1. storage boundary
   2. invocation runner
   3. policy unification
   4. registry/revision separation
   5. extension surface decomposition
   6. tests
Target New Layout
Add these new files:
- agent/extensions/pam/src/core/storage/storeCore.ts
- agent/extensions/pam/src/core/storage/runtimeRepo.ts
- agent/extensions/pam/src/core/storage/registryRepo.ts
- agent/extensions/pam/src/core/storage/governanceRepo.ts
- agent/extensions/pam/src/core/runtime/invocationRunner.ts
- agent/extensions/pam/src/core/runtime/executor.ts
- agent/extensions/pam/src/core/runtime/modelExecutor.ts
- agent/extensions/pam/src/core/runtime/compositeExecutor.ts
- agent/extensions/pam/src/core/runtime/manifest.ts
- agent/extensions/pam/src/core/policy/compiler.ts
- agent/extensions/pam/src/core/policy/runtimeGate.ts
- agent/extensions/pam/src/core/registry/loader.ts
- agent/extensions/pam/src/core/registry/revisions.ts
- agent/extensions/pam/src/core/types/runtime.ts
- agent/extensions/pam/src/core/types/registry.ts
- agent/extensions/pam/src/core/types/policy.ts
- agent/extensions/pam/src/core/types/governance.ts
- agent/extensions/pam/src/registerCoreTools.ts
- agent/extensions/pam/src/registerOpsTools.ts
- agent/extensions/pam/src/registerUi.ts
These new files are not optional in this plan; they are the concrete module boundaries the rest of the refactor is anchored on.
Existing Files To Touch
1. agent/extensions/pam/src/store.ts
Action: split, keep as compatibility facade.
Do exactly this:
1. Move low-level storage helpers into src/core/storage/storeCore.ts:
   - SCHEMA_VERSION
   - DEFAULT_STORE_DIR
   - now
   - id
   - sha256Text
   - sha256File
   - inferMimeType
   - redactJson
   - parseStoredState
2. Keep MeshStore in src/store.ts, but shrink it so it only owns:
   - directory getters
   - init
   - emptyState
   - load
   - save
   - appendEvent
   - record
   - writePromptSnapshot
   - readPromptSnapshot
   - replay
3. Add update<T>(label: string, fn: (state: MeshState) => Promise<T> | T): Promise<T> to MeshStore.
   - It must:
     - call load
     - pass mutable state to fn
     - call save exactly once after fn
     - serialize concurrent callers in-process with a private promise queue
4. Remove these domain methods from MeshStore:
   - createAgent
   - setAgentStatus
   - enqueueTask
   - linkArtifact
   - readArtifactExcerpt
   - addAttachment
   - annotate
   - createInquiry
   - answerInquiry
   - upsertLearningCandidate
   - recordLearningProposal
5. Re-export moved helpers from src/store.ts so existing imports do not break yet.
2. agent/extensions/pam/src/types.ts
Action: split, keep as compatibility barrel.
Do exactly this:
1. Move type definitions into four files:
   - runtime types to src/core/types/runtime.ts
   - registry types to src/core/types/registry.ts
   - policy types to src/core/types/policy.ts
   - governance types to src/core/types/governance.ts
2. Keep src/types.ts as a barrel that re-exports all four files.
3. Do not rename public types in this phase.
4. Introduce one new type:
   - EffectivePolicy
   It must live in src/core/types/policy.ts and represent the compiled enforcement result used by runtime and manifests.
5. Introduce one new type:
   - InvocationExecutionResult
   It must live in src/core/types/runtime.ts and normalize executor outputs for both model-backed and composite execution.
3. agent/extensions/pam/src/flow.ts
Action: reduce responsibilities; stop owning durable invocation lifecycle.
Do exactly this:
1. Keep:
   - FlowCall
   - ChainBuilderImpl
   - parallel
   - loop
   - thread
   - forkFrom
   - graph persistence helpers
2. Remove direct durable invocation construction from invokeComposite.
3. Delete the current split behavior where:
   - typed model-backed calls use callAgentService
   - composite calls build their own task/invocation/manifest locally
4. Replace invoke internals so both typed agent kinds call InvocationRunner.run.
5. Keep prompt rendering in flow.ts only if needed to produce typed input/task/system prompt.
6. Move durable state mutation helpers out of this file:
   - ensureAgentRecord
   - markCancelled
7. Replace recordChildInvocation so it only records the flow edge event and does not imply ownership of invocation lifecycle.
8. Keep the public createFlow export unchanged.
4. agent/extensions/pam/src/services/dispatch.ts
Action: convert into compatibility facade over the new runner.
Do exactly this:
1. Create an InvocationRunner instance and route all agent execution through it.
2. Remove post-hoc invocation creation in callAgentService.
   - The runner must create the invocation before execution starts.
3. Keep these exported names:
   - callAgentService
   - runAgentService
   - runParallelService
   - chainAgentsService
4. Change callAgentService so it:
   - validates deferred flags
   - builds a normalized invocation request
   - calls InvocationRunner.run
   - returns the runner result adapted to PamCallAgentResult
5. Leave runParallelService and chainAgentsService as orchestration facades, but make them call callAgentService only.
6. Remove any manifest creation from this file.
7. Remove any direct writes to state.invocations.
8. Keep report writing here only for orchestration reports, not per-invocation manifests.
5. agent/extensions/pam/src/piAdapter.ts
Action: rename in responsibility, not path yet; turn into model executor internals.
Do exactly this:
1. Keep the file path for compatibility during this refactor.
2. Move the core implementation into src/core/runtime/modelExecutor.ts.
3. Leave src/piAdapter.ts exporting a thin wrapper around runModelExecutor.
4. Remove direct store.load()/save() mutation logic from this file.
5. Replace those mutations with calls into RuntimeRepo:
   - markTaskRunning
   - updateAgentSessionBinding
   - finalizeTaskFromDispatch
6. Keep structured output finalization here or in modelExecutor.ts, but not in both.
7. Keep recordSemanticPiEvents, but call it after repository finalization.
6. agent/extensions/pam/src/sdkDispatch.ts
Action: narrow to pure Pi SDK transport adapter.
Do exactly this:
1. Keep:
   - SDK import
   - tool construction
   - session open/create
   - subscription/event capture
   - prompt call
   - timeout handling
2. Do not let this file interpret policy semantics beyond consuming already-compiled tool config.
3. Replace selectedToolNames(policy) usage with an input contract that receives exact tool names from EffectivePolicy.
4. Remove read-only inference from this file.
5. Keep fakeSdkDispatch support unchanged, but make it consume compiled tool names from the request.
6. Rename SdkDispatchRequest.executionPolicy to effectivePolicy in this file and all direct callers.
7. agent/extensions/pam/src/executionPolicy.ts
Action: replace with compatibility barrel over new compiler.
Do exactly this:
1. Move policy compilation logic to src/core/policy/compiler.ts.
2. Keep resolveInvocationPolicy exported from src/executionPolicy.ts, but reimplement it as a wrapper over compileEffectivePolicy.
3. Rename the internal result type from ResolvedInvocationPolicy to EffectivePolicy.
4. Preserve enforcePromptLimit, but move the actual implementation into compiler.ts.
5. Stop storing aspirational fields as if they are enforced.
6. The compiler output must explicitly separate:
   - declared configuration
   - enforced tool configuration
   - runtime guard rules
   - limits
   - manifest snapshot
8. agent/extensions/pam/src/policy.ts
Action: convert into runtime gate module wrapper.
Do exactly this:
1. Move the real implementation to src/core/policy/runtimeGate.ts.
2. Keep evaluateToolPolicy and recordPolicyDecision exported from src/policy.ts as wrappers.
3. Change runtime gate evaluation so it accepts EffectivePolicy when available.
4. Keep the existing hard-coded protections:
   - broad rm -rf
   - direct .env writes
5. Re-express those protections as named runtime guard rules instead of ad hoc checks embedded in the wrapper.
9. agent/extensions/pam/src/invocationManifest.ts
Action: move to runtime core and consume compiled policy.
Do exactly this:
1. Move the main implementation to src/core/runtime/manifest.ts.
2. Keep src/invocationManifest.ts as a re-export wrapper.
3. Replace use of availableToolsForPolicy with EffectivePolicy.availableTools.
4. Stop recomputing policy shape inside the manifest builder.
5. The manifest must record the compiled enforcement snapshot, not the pre-compiled raw policy definition.
10. agent/extensions/pam/src/registry.ts
Action: split loader and revision management.
Do exactly this:
1. Move file discovery and trusted import logic to src/core/registry/loader.ts.
2. Move revision lifecycle helpers to src/core/registry/revisions.ts.
3. Keep src/registry.ts exporting the public helpers for compatibility.
4. Replace direct state mutation with RegistryRepo.
5. Keep reloadRegistry, but make it:
   - discover files
   - load definitions
   - persist immutable revision/source metadata through RegistryRepo
6. Stop using mutable sourcePath as the primary active execution pointer.
7. Execution must resolve currentRevisionId to an immutable stored source path.
11. agent/extensions/pam/src/services/agentEvolution.ts
Action: separate runtime agent storage from definition source storage.
Do exactly this:
1. Stop writing saved definition sources to ctx.store.agentsDir.
2. Write all agent definition source files into a dedicated revision source directory:
   - ctx.store.agentRevisionsDir/sources/<revisionId>.ts
3. When creating a draft revision:
   - compute revisionId first
   - then write the source file using revisionId in the filename
4. On approval:
   - mark the chosen revision active
   - update registry active pointer
   - do not rely on importing a mutable path outside the revision source store
5. Replace state writes with RegistryRepo.
12. agent/extensions/pam/src/services/index.ts
Action: update exports to new boundaries.
Do exactly this:
1. Keep current exports for compatibility.
2. Add exports for any new service-facing wrappers needed after extraction.
3. Do not export the new core modules directly from here.
4. Ensure existing callers of ./services still compile.
13. agent/extensions/pam/src/services.ts
Action: keep as compatibility barrel, update comment.
Do exactly this:
1. Keep the file.
2. Update the top comment so it references the new core/runtime split.
3. Continue re-exporting from ./services/index.
14. agent/extensions/pam/src/sdk.ts
Action: no functional change; compatibility only.
Do exactly this:
1. Keep it unchanged except for import path updates if required by the SDK type split.
2. Do not alter its public export behavior.
15. agent/extensions/pam/index.ts
Action: decompose registration, keep entrypoint.
Do exactly this:
1. Keep persistentAgentMesh(pi) as the default export.
2. Extract tool/UI/event registration into:
   - src/registerCoreTools.ts
   - src/registerOpsTools.ts
   - src/registerUi.ts
3. In index.ts, call those registration helpers in order.
4. Keep global tool_call policy hook registration here, but delegate evaluation/recording logic to runtimeGate.
5. Do not change tool names in this phase.
6. Do not remove any existing tool from the public surface in this phase.
16. agent/extensions/pam/src/services/agents.ts
Action: swap direct store domain methods for repository calls.
Do exactly this:
1. Replace any calls to store.createAgent or store.setAgentStatus with RuntimeRepo.
2. Do not keep agent state mutation logic in this file.
3. This file remains a service wrapper only.
17. agent/extensions/pam/src/services/tasks.ts
Action: swap direct queue/task mutation for repository calls.
Do exactly this:
1. Replace any direct queue/task writes with RuntimeRepo.
2. Keep query formatting logic if present.
3. No new lifecycle logic should live here.
18. agent/extensions/pam/src/services/runs.ts
Action: repository-backed read service.
Do exactly this:
1. Replace direct reads of raw store state with RuntimeRepo query methods where practical.
2. Keep projection-building/read formatting here only.
19. agent/extensions/pam/src/services/artifacts.ts
Action: move artifact mutation off MeshStore.
Do exactly this:
1. Replace store.linkArtifact, store.readArtifactExcerpt, store.addAttachment usage with RuntimeRepo or a dedicated artifact repository backed by store.update.
2. Keep public service exports unchanged.
20. agent/extensions/pam/src/services/messages.ts
Action: repository-backed messaging.
Do exactly this:
1. Replace direct state mutation with RuntimeRepo.
2. Keep this service as messaging orchestration only.
21. agent/extensions/pam/src/services/inquiries.ts
Action: governance repository-backed.
Do exactly this:
1. Replace store.createInquiry and store.answerInquiry usage with GovernanceRepo.
2. Keep response shaping here.
22. agent/extensions/pam/src/services/learning.ts
Action: governance repository-backed.
Do exactly this:
1. Replace learning candidate/proposal state mutation with GovernanceRepo.
2. Keep public service shape unchanged.
23. agent/extensions/pam/src/services/registry.ts
Action: registry repository-backed.
Do exactly this:
1. Route list/show/reload/validate helpers through RegistryRepo and core/registry/*.
2. Keep exported service function names unchanged.
24. agent/extensions/pam/src/services/gates.ts
Action: adapt to new policy/runtime gate types.
Do exactly this:
1. Update imports from policy.ts or types.ts as needed.
2. Ensure gate reporting reads the new runtime guard rule identifiers consistently.
25. agent/extensions/pam/src/services/audits.ts
Action: update type imports and manifest/policy field usage.
Do exactly this:
1. Update any code that reads manifest policy fields so it uses the compiled enforcement snapshot fields.
2. No behavior expansion in this phase.
26. agent/extensions/pam/src/services/sessions.ts
Action: minimal type-path updates.
Do exactly this:
1. Update imports if types moved.
2. No other planned behavior changes unless compile errors require them.
27. agent/extensions/pam/src/services/schema.ts
Action: minimal type-path updates.
Do exactly this:
1. Update imports if moved types affect schema validation.
2. No behavior redesign in this phase.
28. agent/extensions/pam/src/session-search.ts
Action: import/path updates only.
Do exactly this:
1. Update type imports if they moved.
2. Do not redesign session-search in this refactor.
29. agent/extensions/pam/src/structuredOutput.ts
Action: normalize executor integration points.
Do exactly this:
1. Keep structured output tool definitions and validation here.
2. Update call sites so:
   - modelExecutor uses it for SDK-backed model runs
   - compositeExecutor uses the same result shape for local composite output validation
3. Do not duplicate structured output result construction in multiple files.
30. agent/extensions/pam/src/piJsonEvents.ts
Action: no redesign, only import updates.
Do exactly this:
1. Update imports if type paths changed.
2. Keep behavior unchanged.
31. agent/extensions/pam/src/sdk/index.ts
Action: update type re-exports if needed.
Do exactly this:
1. Keep public SDK exports unchanged.
2. If internal types moved, re-export them from the same public path.
32. agent/extensions/pam/src/sdk/types.ts
Action: align policy definition docs/types with actual enforcement model.
Do exactly this:
1. Keep PolicyDefinition shape unless breaking changes are unavoidable.
2. Add explicit comments or metadata indicating which fields are enforced today.
3. If possible without breaking callers, add an enforcementNotes-style field in internal compiled output, not in public authored definitions.
33. agent/extensions/pam/src/sdk/policy.ts
Action: make builtins compile cleanly to the new EffectivePolicy.
Do exactly this:
1. Keep existing builtin policy exports.
2. Update them only if needed so the new compiler produces consistent tool/limit outputs.
34. agent/extensions/pam/src/sdk/define.ts
Action: no behavior redesign, import-path updates only.
Do exactly this:
1. Update imports if type files moved.
2. Keep validation behavior unchanged.
35. agent/extensions/pam/src/sdk/prompt.ts
Action: minimal import-path updates.
36. agent/extensions/pam/src/sdk/schema.ts
Action: minimal import-path updates.
37. agent/extensions/pam/src/orchestrationSchema.ts
Action: update imports if PamRunParallelRequest, PamChainAgentsRequest, or related types moved.
38. agent/extensions/pam/src/cli.ts
Action: import-path updates only unless compile failures require more.
39. agent/extensions/pam/src/selftest.ts
Action: update imports and expectations for the new invocation runner path.
40. agent/extensions/pam/src/selftest-main.ts
Action: import-path updates only.
41. agent/extensions/pam/src/realSdkEventSmoke.ts
Action: import-path updates only.
42. agent/extensions/pam/src/reports.ts
Action: update imports if manifest or policy result types moved.
43. agent/extensions/pam/src/audit.ts
Action: update imports if manifest or policy result types moved.
44. agent/extensions/pam/src/inquiry.ts
Action: update imports if governance types moved.
45. agent/extensions/pam/src/learning.ts
Action: update imports if governance types moved.
46. agent/extensions/pam/src/agentDefinitions.ts
Action: removed.
Do exactly this:
1. Do not reintroduce Markdown Pi-native agent discovery/import into runtime paths.
2. Use the typed TypeScript registry/revision source store for agent definitions.
3. If a one-time migration is needed later, implement it as an explicit converter rather than automatic Markdown discovery.
47. agent/extensions/pam/src/artifactLinter.ts
Action: import-path updates only.
48. agent/extensions/pam/src/sessionParser.ts
Action: import-path updates only.
Files To Add Concrete Logic In
49. agent/extensions/pam/src/core/storage/storeCore.ts
Action: new file.
Do exactly this:
1. Move all pure storage helpers here from src/store.ts.
2. Export them for use by repositories and wrappers.
50. agent/extensions/pam/src/core/storage/runtimeRepo.ts
Action: new file.
Do exactly this:
1. Implement:
   - ensureAgentRecord
   - createTaskAndRun
   - markTaskRunning
   - finalizeTask
   - createInvocation
   - finalizeInvocation
   - recordFlowGraph
   - updateAgentSessionBinding
   - linkArtifact
   - readArtifactExcerpt
   - addAttachment
2. Every mutating method must use store.update.
3. Move logic out of:
   - store.ts
   - flow.ts
   - services/dispatch.ts
   - piAdapter.ts
51. agent/extensions/pam/src/core/storage/registryRepo.ts
Action: new file.
Do exactly this:
1. Implement:
   - saveRevision
   - listRevisions
   - approveRevision
   - setActiveAgentRevision
   - savePromptRecord
   - savePolicyRecord
   - getActiveTypedAgent
2. Move state mutation logic out of:
   - registry.ts
   - services/agentEvolution.ts
52. agent/extensions/pam/src/core/storage/governanceRepo.ts
Action: new file.
Do exactly this:
1. Implement:
   - createAnnotation
   - createInquiry
   - answerInquiry
   - upsertLearningCandidate
   - recordLearningProposal
   - recordGateDecision
2. Move state mutation logic out of:
   - store.ts
   - policy.ts
   - governance services
53. agent/extensions/pam/src/core/runtime/executor.ts
Action: new file.
Do exactly this:
1. Define the executor interface used by InvocationRunner.
2. Require both executors to return InvocationExecutionResult.
54. agent/extensions/pam/src/core/runtime/modelExecutor.ts
Action: new file.
Do exactly this:
1. Move SDK-backed execution lifecycle from piAdapter.ts.
2. Accept:
   - normalized invocation request
   - compiled EffectivePolicy
   - runtime records
3. Use sdkDispatch.ts strictly as transport.
55. agent/extensions/pam/src/core/runtime/compositeExecutor.ts
Action: new file.
Do exactly this:
1. Move composite definition.run(...) lifecycle from flow.ts.
2. Validate final output with the shared structured output result shape.
3. Do not mutate store state directly; call RuntimeRepo.
56. agent/extensions/pam/src/core/runtime/invocationRunner.ts
Action: new file.
Do exactly this:
1. This file becomes the only place that owns invocation lifecycle ordering.
2. Implement exact sequence:
   - resolve typed definition or durable agent
   - compile effective policy
   - ensure agent record
   - create task/run
   - create invocation
   - create manifest
   - execute with chosen executor
   - finalize task/run/invocation
   - return normalized result
3. flow.ts and services/dispatch.ts must both delegate here.
57. agent/extensions/pam/src/core/runtime/manifest.ts
Action: new file.
Do exactly this:
1. Move manifest creation implementation here from src/invocationManifest.ts.
2. Consume compiled EffectivePolicy directly.
58. agent/extensions/pam/src/core/policy/compiler.ts
Action: new file.
Do exactly this:
1. Implement compilation from:
   - request policy id
   - typed defaults
   - agent execution policy
   - builtin or registry policy definition
2. Return EffectivePolicy.
3. Keep prompt limit enforcement here.
59. agent/extensions/pam/src/core/policy/runtimeGate.ts
Action: new file.
Do exactly this:
1. Move runtime gate evaluation from src/policy.ts.
2. Represent each rule with stable metadata:
   - ruleId
   - severity
   - applies(event)
   - reason
3. Keep current guard behavior exactly the same in phase 1.
60. agent/extensions/pam/src/core/registry/loader.ts
Action: new file.
Do exactly this:
1. Move trusted discovery and TS module import logic from src/registry.ts.
2. Preserve current trusted-local loading behavior.
61. agent/extensions/pam/src/core/registry/revisions.ts
Action: new file.
Do exactly this:
1. Move revision transformation helpers from src/registry.ts.
2. Add helper to compute immutable revision source path from revisionId.
62. agent/extensions/pam/src/registerCoreTools.ts
Action: new file.
Do exactly this:
1. Move core tool registration out of index.ts:
   - registry tools
   - run/call/parallel/chain tools
   - status/queue/run/dispatch tools
63. agent/extensions/pam/src/registerOpsTools.ts
Action: new file.
Do exactly this:
1. Move ops tool registration out of index.ts:
   - artifact
   - audit
   - schema
   - session search/excerpt
64. PAM-specific feedback wrapper tool
Action: removed.
Do exactly this:
1. Do not add a duplicate PAM-specific model-facing feedback tool.
2. Use the generic Improvement Kit `feedback_record` tool with `domain=pam` for model-facing feedback capture.
3. Keep user-facing feedback commands under registerUi where PAM namespace behavior is needed.
65. agent/extensions/pam/src/registerUi.ts
Action: new file.
Do exactly this:
1. Move:
   - message renderer
   - UI snapshot helpers
   - session lifecycle UI hooks
2. Keep actual policy tool_call hook registration in index.ts.
Tests To Touch
66. agent/extensions/pam/test/store.test.ts
Action: expand.
Do exactly this:
1. Add tests for store.update serialization.
2. Add tests proving moved domain mutations now happen through repos, not MeshStore instance methods.
67. agent/extensions/pam/test/flow.test.ts
Action: update.
Do exactly this:
1. Assert flow.call for typed model-backed and composite agents both pass through one lifecycle shape.
2. Stop testing old composite special-case persistence flow.
68. agent/extensions/pam/test/composite.test.ts
Action: update.
Do exactly this:
1. Assert composite execution uses the same invocation creation/finalization timing semantics as model-backed execution.
69. agent/extensions/pam/test/policy-enforcement.test.ts
Action: expand.
Do exactly this:
1. Add tests for compiled EffectivePolicy.
2. Add tests proving runtime guard rules and tool allowlists are consistent.
70. agent/extensions/pam/test/invocation-manifest.test.ts
Action: update.
Do exactly this:
1. Assert manifest records compiled enforcement snapshot fields.
2. Assert tool list comes from compiled policy, not recomputed locally.
71. agent/extensions/pam/test/registry.test.ts
Action: expand.
Do exactly this:
1. Add tests for active revision id resolving to immutable revision source path.
2. Add tests for approval updating active pointer only.
72. agent/extensions/pam/test/agent-evolution.test.ts
Action: expand.
Do exactly this:
1. Assert source files are written under revision source storage, not agentsDir.
2. Assert approval activates revision ids correctly.
73. agent/extensions/pam/test/public-surface.test.ts
Action: update.
Do exactly this:
1. Verify public exports remain stable from:
   - src/sdk.ts
   - src/services.ts
   - extension tool names
2. Add assertions that new core modules are not accidentally exported via public barrels unless intended.
74. agent/extensions/pam/test/typed-sdk.test.ts
Action: import-path updates only unless compiler changes surface behavior.
75. agent/extensions/pam/test/structured-output.test.ts
Action: update.
Do exactly this:
1. Assert both executors normalize structured output into the same result shape.
76. agent/extensions/pam/test/session-search.test.ts
Action: import-path updates only unless type split forces more.
Implementation Sequence
1. Add new core type files and convert src/types.ts into a barrel.
2. Add store.update and create the three repositories.
3. Move domain mutations out of MeshStore.
4. Add InvocationRunner, executor.ts, modelExecutor.ts, compositeExecutor.ts, manifest.ts.
5. Rewire flow.ts and services/dispatch.ts to the runner.
6. Add compiler.ts and runtimeGate.ts; convert executionPolicy.ts and policy.ts into wrappers.
7. Split registry internals and fix immutable revision source storage.
8. Decompose index.ts into registrar files.
9. Update services to use repositories.
10. Update tests in the order listed above.
Acceptance Criteria
1. No direct store.load() / mutate / store.save() remains in:
   - flow.ts
   - services/dispatch.ts
   - piAdapter.ts
   - registry.ts
   - services/agentEvolution.ts
2. MeshStore no longer contains task/agent/governance domain methods.
3. Both model-backed and composite execution create invocation records before execution begins.
4. One compiled policy object drives:
   - available tools
   - limits
   - runtime gate behavior
   - manifest policy snapshot
5. Approved typed agents execute from immutable revision source paths.
6. Public tool names and public SDK exports stay unchanged.
7. All PAM tests pass after updates.
