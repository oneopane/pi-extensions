import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_STORE_DIR, MeshStore } from "./store";
import { RuntimeRepo } from "./core/storage/runtimeRepo";
import { GovernanceRepo } from "./core/storage/governanceRepo";
import { dispatchTask } from "./piAdapter";
import { smokeTestPiSdkAdapter } from "./sdkDispatch";
import { generateRunAudit, generateSessionAudit } from "./audit";
import { recordSemanticPiEvents } from "./piJsonEvents";
import { parsePiSession } from "./sessionParser";
import { executeReadOnlyInquiry } from "./inquiry";
import { discoverAgentDefinitions } from "./agentDefinitions";
import { createLearningProposal, enqueueLearningsFromAudits, transitionLearningProposal } from "./learning";
import { buildLiveRunProjection, writeOperationalReport } from "./reports";
import persistentAgentMesh from "../index";
import { ackMessageService, annotateService, auditSessionService, buildThinkMessage, callAgentService, improveService, inspectPamObject, listProgramsService, protocolService, readMessageService, runAgentService, runProgramService, sendMessageService, serviceContext, sessionFindService, statusService, validateSchemaService, warningGateService } from "./services";
import { evaluateToolPolicy } from "./policy";

export async function runSelftest(): Promise<{ ok: true; cwd: string; agentId: string; taskId: string; attachmentId: string; annotationId: string; inquiryId: string; operationalReportPath: string; stressTasks: number }> {
const cwd = await mkdtemp(join(tmpdir(), "pam-selftest-"));
const oldSessionRoots = process.env.PAM_SESSION_ROOTS;
const oldFakeSdkDispatch = process.env.PAM_FAKE_SDK_DISPATCH;
const oldPamStoreDirGlobal = process.env.PAM_STORE_DIR;
const oldPamExtensionEnabled = process.env.PAM_EXTENSION_ENABLED;
const oldCwd = process.cwd();
try {
  if (!DEFAULT_STORE_DIR.endsWith(".pi/agent/pam")) throw new Error(`global default store mismatch: ${DEFAULT_STORE_DIR}`);
  const store = new MeshStore("mesh", cwd);
  const runtimeRepo = new RuntimeRepo(store);
  const governanceRepo = new GovernanceRepo(store);
  const agent = await runtimeRepo.ensureAgentRecord({ agentId: "agent-test", role: "worker", maxDepth: 1, systemPrompt: "keep this private" });
  const task = await runtimeRepo.createTaskAndRun({ agentId: agent.agentId, prompt: "hello" });
  if (agent.session.bindingStatus !== "missing" || agent.session.interactable || agent.session.sessionPath) throw new Error("new PAM agent should not create a private Pi session path");
  if ((await Bun.file(join(store.dir, "agents", agent.agentId, "agent.json")).exists()) !== true) throw new Error("agent metadata file missing");
  let childTaskId = "";
  let blocked = false; try { const child = await runtimeRepo.createTaskAndRun({ agentId: agent.agentId, prompt: "too deep", parentTaskId: task.taskId }); childTaskId = child.taskId; await runtimeRepo.createTaskAndRun({ agentId: agent.agentId, prompt: "too deep 2", parentTaskId: child.taskId }); } catch { blocked = true; }
  if (!blocked || !childTaskId) throw new Error("depth limit was not enforced");
  const result = await dispatchTask(store, task, agent, { dryRun: true, retryCount: 2 });
  if (result.exitCode !== 0 || result.attempt !== 1 || result.backend !== "sdk") throw new Error("dry-run SDK dispatch failed");
  const replay = await store.replay(); if (!replay.agents[agent.agentId] || replay.agents[agent.agentId].systemPrompt !== "keep this private" || replay.tasks[task.taskId]?.prompt !== "hello" || replay.tasks[task.taskId]?.status !== "succeeded" || replay.tasks[childTaskId]?.parentTaskId !== task.taskId || replay.runs[task.runId].rootTaskIds.includes(childTaskId) || replay.inbox.includes(task.taskId) || replay.outbox.includes(task.taskId)) throw new Error("event-log replay missing projection data");
  const eventText = await Bun.file(store.eventsPath).text();
  if (eventText.includes("hello") || eventText.includes("too deep") || eventText.includes("keep this private")) throw new Error("event log leaked prompt text");
  await store.record("redaction.selftest", [{ token: "tok-secret", password: "pw-secret", nested: { apiKey: "key-secret", private_key: "private-secret" } }]);
  const redactionText = await Bun.file(store.eventsPath).text();
  if (redactionText.includes("tok-secret") || redactionText.includes("pw-secret") || redactionText.includes("key-secret") || redactionText.includes("private-secret")) throw new Error("event log leaked known secret key fields");
  if (!redactionText.includes("pi.dispatch.attempt.started")) throw new Error("dispatch attempt event missing");
  const attachmentPath = join(cwd, "note.txt");
  await writeFile(attachmentPath, "attachment body");
  const attachment = await runtimeRepo.addAttachment({ path: attachmentPath, mimeType: "text/plain", maxBytes: 1024 });
  if (!attachment.sha256 || attachment.sizeBytes !== 15 || attachment.mimeType !== "text/plain" || !attachment.transportRef) throw new Error("attachment metadata incomplete");
  const annotation = await annotateService(serviceContext(store), { labels: ["selftest"], severity: "warn", note: "operator note", runId: task.runId, taskId: task.taskId, agentId: agent.agentId, artifactIds: [attachment.attachmentId], classification: "GAP" });
  const replay2 = await store.replay();
  if (!replay2.attachments[attachment.attachmentId]) throw new Error("attachment replay missing");
  const nestedCwd = join(cwd, "sub", "project");
  await mkdir(join(cwd, ".pi", "agents"), { recursive: true });
  await writeFile(join(cwd, ".pi", "agents", "nearest.md"), "---\nrole: worker\n---\nnearest project prompt");
  await mkdir(nestedCwd, { recursive: true });
  const discovered = await discoverAgentDefinitions(nestedCwd, join(cwd, "empty-home"));
  if (!discovered.some(d => d.name === "nearest" && d.sourceScope === "project" && d.systemPrompt === "nearest project prompt")) throw new Error("nearest ancestor .pi/agents discovery failed");

  const registeredTools: Record<string, any> = {};
  const registeredCommands: Record<string, any> = {};
  const eventHandlers: Record<string, any> = {};
  const customMessages: any[] = [];
  persistentAgentMesh({ on(name: string, handler: any) { eventHandlers[name] = handler; }, registerCommand(name: string, command: any) { registeredCommands[name] = command; }, registerTool(tool: any) { registeredTools[tool.name] = tool; }, sendMessage(message: any) { customMessages.push(message); } } as any);
  const removedCompatToolName = ["pam", "minimal", "sub" + "agent", "compat"].join("_");
  if (!registeredTools.pam_call_agent || !registeredTools.pam_run_agent || !registeredTools.pam_run_parallel || !registeredTools.pam_chain_agents || !registeredTools.pam_registry || !registeredTools.pam_create_agent || !registeredTools.pam_edit_agent || !registeredTools.pam_approve_agent_revision || !registeredTools.pam_run_composite || !registeredTools.pam_session_search || !registeredTools.pam_session_excerpt || !registeredTools.pam_schema_validate || registeredTools.pam_validate_work || registeredTools.pam_find_sessions || registeredTools[removedCompatToolName]) throw new Error("active PAM tool registration is incorrect");
  if (!registeredCommands.pam || !registeredCommands["pam:status"] || !registeredCommands["pam:schema"] || !registeredCommands["pam:fb:note"] || !registeredCommands["pam:latest"] || !registeredCommands["pam:inbox"] || !registeredCommands["pam:doctor"] || !registeredCommands["pam:action"]) throw new Error("phase1/phase3 extension command routing incomplete");
  const programDefs = await listProgramsService(serviceContext(store));
  if (!programDefs.some(program => program.id === "std.ralph.loop") || !programDefs.some(program => program.id === "std.rlm.workspace")) throw new Error("program registry selftest missing standard programs");
  const programRun = await runProgramService(serviceContext(store), { program: "std.ralph.loop", input: { task: "selftest program", maxIterations: 1 } });
  if (!programRun.programRunId || !["succeeded", "exhausted"].includes(programRun.status)) throw new Error("std.ralph.loop program run selftest failed");
  const programProjection = await inspectPamObject(serviceContext(store), { type: "program", id: "std.ralph.loop" });
  const programRunProjection = await inspectPamObject(serviceContext(store), { type: "programRun", id: programRun.programRunId });
  if (programProjection.ref.type !== "program" || programRunProjection.ref.type !== "programRun") throw new Error("program object/programRun projection selftest failed");
  const defaultTelemetryStore = join(cwd, "default-telemetry-store");
  process.env.PAM_STORE_DIR = defaultTelemetryStore;
  delete process.env.PAM_EXTENSION_ENABLED;
  process.chdir(cwd);
  const defaultTelemetryCtx = { hasUI: true, ui: { notify() {}, setStatus() {}, setWidget() {} }, sessionManager: { getSessionFile: () => join(cwd, "default-telemetry-session.jsonl") } };
  await eventHandlers.session_start?.({ sessionId: "default-telemetry-session" }, defaultTelemetryCtx);
  await eventHandlers.agent_start?.({ sessionId: "default-telemetry-session", agentId: "default-agent" }, defaultTelemetryCtx);
  await eventHandlers.turn_start?.({ sessionId: "default-telemetry-session", turnId: "default-turn" }, defaultTelemetryCtx);
  await eventHandlers.tool_execution_start?.({ sessionId: "default-telemetry-session", turnId: "default-turn", toolName: "read", toolCallId: "default-tool" }, defaultTelemetryCtx);
  await eventHandlers.tool_execution_end?.({ sessionId: "default-telemetry-session", turnId: "default-turn", toolName: "read", toolCallId: "default-tool" }, defaultTelemetryCtx);
  await eventHandlers.tool_call?.({ sessionId: "default-telemetry-session", turnId: "default-turn", toolName: "read", toolCallId: "default-tool-call", input: { path: "README.md" } }, defaultTelemetryCtx);
  process.chdir(oldCwd);
  if (oldPamStoreDirGlobal === undefined) delete process.env.PAM_STORE_DIR; else process.env.PAM_STORE_DIR = oldPamStoreDirGlobal;
  if (oldPamExtensionEnabled === undefined) delete process.env.PAM_EXTENSION_ENABLED; else process.env.PAM_EXTENSION_ENABLED = oldPamExtensionEnabled;
  const defaultTelemetryText = await Bun.file(join(defaultTelemetryStore, "events.jsonl")).text();
  for (const expected of ["pi.extension.session_start", "pi.extension.agent_start", "pi.extension.turn_start", "pi.extension.tool_execution_start", "pi.extension.tool_execution_end", "pi.extension.tool_call", "policy.decision"]) {
    if (!defaultTelemetryText.includes(expected)) throw new Error(`default extension telemetry missing ${expected}`);
  }
  if (!defaultTelemetryText.includes("default-telemetry-session.jsonl") || !defaultTelemetryText.includes("default-agent") || !defaultTelemetryText.includes("default-turn") || !defaultTelemetryText.includes("read")) throw new Error("default extension telemetry missing session/agent/turn/tool identifiers");
  if (evaluateToolPolicy({ toolName: "bash", input: { command: "rm -rf /" } }).allowed || evaluateToolPolicy({ toolName: "write", input: { path: ".env" } }).allowed) throw new Error("blocked policy fixtures failed");
  if (!evaluateToolPolicy({ toolName: "read", input: { path: "README.md" } }).allowed || evaluateToolPolicy({ toolName: "pam_run_agent", input: {} }).severity !== "info") throw new Error("allowed policy fixtures failed");
  const policyNotifications: string[] = [];
  const policyStatuses: Record<string, string> = {};
  const policyCtx = { hasUI: true, ui: { notify(message: string) { policyNotifications.push(message); }, setStatus(key: string, value: string) { policyStatuses[key] = value; }, setWidget() {} }, sessionManager: { getSessionFile: () => undefined } };
  const oldPolicyStoreDir = process.env.PAM_STORE_DIR;
  process.env.PAM_STORE_DIR = join(cwd, "mesh");
  await eventHandlers.session_start?.({ sessionId: "phase3-selftest" }, policyCtx);
  await eventHandlers.tool_call?.({ toolCallId: "allowed-call", toolName: "read", input: { path: "README.md" }, turnId: "turn-1", sessionId: "phase3-selftest" }, policyCtx);
  const blockedPolicy = await eventHandlers.tool_call?.({ toolCallId: "blocked-call", toolName: "bash", input: { command: "rm -rf /" }, turnId: "turn-1", sessionId: "phase3-selftest" }, policyCtx);
  if (!blockedPolicy?.block || !policyNotifications.some(m => m.includes("PAM policy blocked")) || !policyStatuses.pam?.includes("PAM:") || !policyStatuses["pam-policy"]?.includes("blocked")) throw new Error("tool_call policy notify/status selftest failed");
  const headlessUiCalls: string[] = [];
  const headlessCtx = { hasUI: false, sessionManager: { getSessionFile: () => undefined } };
  await registeredCommands.pam.handler("status", headlessCtx);
  await registeredCommands.pam.handler("dashboard", headlessCtx);
  if (customMessages.some(m => m?.customType === "pam-status-snapshot")) throw new Error("headless /pam status/dashboard emitted custom UI messages");
  const missingUiCtx = { hasUI: false, ui: { notify() { headlessUiCalls.push("notify"); }, setStatus() { headlessUiCalls.push("setStatus"); }, setWidget() { headlessUiCalls.push("setWidget"); } }, sessionManager: { getSessionFile: () => undefined } };
  await registeredCommands.pam.handler("status", missingUiCtx);
  await registeredCommands.pam.handler("dashboard", missingUiCtx);
  if (headlessUiCalls.length > 0 || customMessages.some(m => m?.customType === "pam-status-snapshot")) throw new Error("headless ctx.hasUI false called UI/custom emission");
  const policyEventText = await Bun.file(store.eventsPath).text();
  if (!policyEventText.includes("allowed-call") || !policyEventText.includes("blocked-call") || !policyEventText.includes("policy.decision") || !policyEventText.includes("tool_call")) throw new Error("policy durable events for allowed/blocked causality missing");
  if (oldPolicyStoreDir === undefined) delete process.env.PAM_STORE_DIR; else process.env.PAM_STORE_DIR = oldPolicyStoreDir;
  const toolSessionDir = join(cwd, "tool-sessions");
  await mkdir(toolSessionDir, { recursive: true });
  const toolSessionPath = join(toolSessionDir, "tool-session.jsonl");
  await writeFile(toolSessionPath, JSON.stringify({ type: "message", timestamp: "2026-05-14T00:00:00.000Z", message: { role: "user", content: "alpha selftest token=tool-secret" } }) + "\n{bad json\n");
  process.env.PAM_SESSION_ROOTS = toolSessionDir;
  const toolSearch = await registeredTools.pam_session_search.execute("selftest-search", { root: toolSessionDir, query: "alpha", limit: 1 });
  if (toolSearch.details.results.length !== 1 || JSON.stringify(toolSearch).includes("tool-secret") || !toolSearch.details.warnings.some((w: string) => w.includes("Malformed JSONL"))) throw new Error("pam_session_search tool details/redaction/warnings failed");
  const toolExcerpt = await registeredTools.pam_session_excerpt.execute("selftest-excerpt", { path: toolSessionPath, aroundLine: 1, contextLines: 0 });
  if (toolExcerpt.details.snippets.length !== 1 || !toolExcerpt.content[0].text.includes("L1:")) throw new Error("pam_session_excerpt tool failed");
  const schemaCheck = await validateSchemaService(serviceContext(store), {});
  if (!schemaCheck.ok || !schemaCheck.scope.includes("Validates existing")) throw new Error("schema file validation selftest failed");
  const envelopePath = join(cwd, "valid-envelope.json");
  await writeFile(envelopePath, JSON.stringify({ schemaVersion: "1.0.0", artifactType: "handoff", artifactId: "artifact-selftest", runId: "run-selftest", producedBy: "selftest", generatedAt: "2026-05-15T00:00:00.000Z", status: "complete", from: "worker", to: "validator", requiredInputs: [], scope: "schema validation" }));
  const artifactSchemaCheck = await registeredTools.pam_schema_validate.execute("schema-selftest", { artifactPath: envelopePath, definition: "handoff" });
  if (!artifactSchemaCheck.details.ok || !artifactSchemaCheck.content[0].text.includes("passed")) throw new Error("pam_schema_validate tool selftest failed");
  const orchestrationYamlPath = join(cwd, "orchestration.yaml");
  await writeFile(orchestrationYamlPath, "schemaVersion: 1.0.0\nartifactType: pamOrchestration\nagents:\n  - id: worker\n    role: worker\ntasks:\n  - id: task-1\n    agent: worker\n    prompt: validate safely\noperations:\n  - id: op-1\n    type: pam_run_agent\n    agent: worker\n    task: validate safely\n");
  const orchestrationCheck = await registeredTools.pam_schema_validate.execute("orchestration-selftest", { artifactPath: orchestrationYamlPath, definition: "orchestration" });
  if (!orchestrationCheck.details.ok || !orchestrationCheck.details.scope.includes("Phase 4")) throw new Error("orchestration YAML schema selftest failed");
  const validFixture = await registeredTools.pam_schema_validate.execute("orchestration-valid-fixture", { artifactPath: join(import.meta.dir, "../test/fixtures/orchestration-valid.json"), definition: "orchestration" });
  if (!validFixture.details.ok) throw new Error(`valid orchestration fixture failed: ${validFixture.details.errors.join("; ")}`);
  const invalidFixture = await registeredTools.pam_schema_validate.execute("orchestration-invalid-fixture", { artifactPath: join(import.meta.dir, "../test/fixtures/orchestration-invalid.json"), definition: "orchestration" });
  if (invalidFixture.details.ok || !invalidFixture.details.errors.some((e: string) => e.includes("pam_run_parallel")) || !invalidFixture.details.errors.some((e: string) => e.includes("sourceExcerpt/diff requires"))) throw new Error("invalid orchestration fixture did not produce actionable operation/context diagnostics");
  const svc = serviceContext(store);
  process.env.PAM_FAKE_SDK_DISPATCH = "1";
  const roleFixtures = ["scout", "worker", "validator", "oracle", "planner", "researcher", "reviewer"] as const;
  for (const role of roleFixtures) await runtimeRepo.ensureAgentRecord({ agentId: `pam-agent-${role}`, role, maxDepth: 3, executionPolicy: { dispatchBackend: "sdk" } });
  const callAgent = await callAgentService(svc, { agent: "worker", task: "fake SDK call", mode: "normal", timeoutMs: 1000, target: "reuse" });
  if (!callAgent.invocationId || !callAgent.session || !callAgent.finalResponse || !callAgent.activities?.length) throw new Error("pam_call_agent direct response/invocation/session failed");
  const runAgent = await runAgentService(svc, { agent: "worker", task: "fake SDK task", mode: "normal", timeoutMs: 1000 });
  if (!runAgent.runId || !runAgent.taskId || !runAgent.invocationId || runAgent.backend !== "sdk" || runAgent.status !== "succeeded" || !runAgent.reportPath || !runAgent.evidenceRefs.some(ref => ref.includes("pi.dispatch.started"))) throw new Error("pam runAgent fake SDK service failed");
  const message = await sendMessageService(svc, { toAgentId: "pam-agent-worker", subject: "selftest", body: "message body", runId: runAgent.runId, invocationId: runAgent.invocationId });
  if ((await readMessageService(svc, message.messageId)).status !== "read" || (await ackMessageService(svc, message.messageId)).status !== "acked") throw new Error("pam durable message lifecycle failed");
  const gate = await warningGateService(svc, { gateId: "SELFTEST-WARN", reason: "selftest warning", runId: runAgent.runId, invocationId: runAgent.invocationId });
  if (gate.status !== "warn") throw new Error("pam warning gate failed");
  for (const role of roleFixtures) {
    const roleResult = await runAgentService(svc, { agent: role, task: `fake ${role}`, mode: "normal", timeoutMs: 1000 });
    if (roleResult.status !== "succeeded" || roleResult.backend !== "sdk" || !roleResult.reportPath) throw new Error(`pam_run_agent ${role} selftest failed`);
  }
  const shadow = await runAgentService(svc, { agent: "worker", task: "shadow fake SDK run", mode: "shadow", timeoutMs: 1000 });
  if (shadow.status !== "succeeded" || shadow.backend !== "sdk" || !shadow.evidenceRefs.some(ref => ref.includes("pi.dispatch.started"))) throw new Error("pam_run_agent shadow SDK selftest failed");
  const sdkSmoke = await smokeTestPiSdkAdapter();
  if (!sdkSmoke.ok) throw new Error(`V3 Pi SDK adapter import/session smoke failed: ${sdkSmoke.blocker}`);
  const existingModelAgent = await runtimeRepo.ensureAgentRecord({ agentId: "existing-model-agent", role: "reviewer", cwd: join(cwd, "old-cwd"), model: "old-model", maxDepth: 3 });
  const overrideCwd = join(cwd, "override-cwd");
  await mkdir(overrideCwd, { recursive: true });
  const precedence = await runAgentService(svc, { agent: existingModelAgent.agentId, task: "check cwd model precedence", cwd: overrideCwd, model: "new-model", timeoutMs: 1000 });
  const precedenceReport = JSON.parse(await Bun.file(precedence.reportPath!).text());
  if (precedence.status !== "succeeded" || !precedenceReport.result.redactedLogs.stdoutExcerpt?.includes("new-model") || !precedenceReport.result.redactedLogs.stdoutExcerpt?.includes("override-cwd")) throw new Error("pam_run_agent cwd/model precedence on existing agent failed");
  const unknown = await runAgentService(svc, { agent: "definitely-not-a-real-agent", task: "unknown", timeoutMs: 1000 });
  if (unknown.status !== "failed" || !unknown.summary.includes("failed") || !unknown.evidenceRefs.some(ref => ref.includes("unknown_agent"))) throw new Error("unknown-agent semantics failed");
  const timedOut = await runAgentService(svc, { agent: "worker", task: "timeout fake", timeoutMs: 1 });
  if (timedOut.status !== "failed" || !timedOut.redactedLogs.stderrExcerpt?.includes("timeout")) throw new Error("pam_run_agent timeout selftest failed");
  const replayAfterRunAgent = await store.replay();
  if (!replayAfterRunAgent.runs[runAgent.runId] || !replayAfterRunAgent.tasks[runAgent.taskId] || !Object.values(replayAfterRunAgent.artifacts).some((a: any) => a.artifactType === "pamRunAgentReport")) throw new Error("pam_run_agent durable records missing");
  const toolRunAgent = await registeredTools.pam_run_agent.execute("selftest-run-agent", { agent: "validator", task: "validate fake", mode: "dry-run", timeout: 1000 });
  if (!toolRunAgent.details.runId || !toolRunAgent.content[0].text.includes("runId=")) throw new Error("pam_run_agent tool failed");
  const contextPacket = { schemaVersion: "1.0.0", artifactType: "pamContextPacket", maxBytes: 4000, items: [{ itemType: "sourceExcerpt", id: "READ-selftest", path: "src/selftest.ts", lineStart: 1, lineEnd: 1, generatedAt: "2026-05-15T00:00:00.000Z", contentHash: "sha256:selftest", freshness: "fresh", content: "selftest context" }] };
  const parallel = await registeredTools.pam_run_parallel.execute("selftest-parallel", { tasks: [{ agent: "worker", task: "parallel A", mode: "dry-run" }, { agent: "validator", task: "parallel B", mode: "dry-run" }], maxConcurrency: 1, contextPacket });
  if (parallel.details.status !== "succeeded" || parallel.details.results.length !== 2 || !parallel.details.reportPath) throw new Error("pam_run_parallel tool failed");
  const parallelReport = JSON.parse(await Bun.file(parallel.details.reportPath).text());
  if (!parallelReport.artifactId || !parallelReport.runId || !parallelReport.nextHandoff || !parallelReport.repoSnapshot?.workingDirectory) throw new Error("canonical orchestration report envelope/linkage missing");
  const extensionStore = new MeshStore(process.env.PAM_STORE_DIR ?? DEFAULT_STORE_DIR);
  const parallelState = await extensionStore.load();
  if (!parallelState.artifacts[parallelReport.artifactId]?.path) throw new Error("canonical orchestration report artifactId is not linked in store");
  const chain = await registeredTools.pam_chain_agents.execute("selftest-chain", { chain: [{ agent: "scout", task: "chain A", mode: "dry-run" }, { agent: "worker", task: "chain B", mode: "dry-run" }], maxIterations: 2 });
  if (chain.details.status !== "succeeded" || chain.details.results.length !== 2 || !chain.details.reportPath) throw new Error("pam_chain_agents tool failed");
  const directStatus = await statusService(svc);
  const cliStatus = Bun.spawnSync({ cmd: ["bun", "run", join(import.meta.dir, "cli.ts"), "status", "--store", "mesh", "--json"], cwd });
  if (cliStatus.exitCode !== 0) throw new Error(`CLI status parity command failed: ${cliStatus.stderr.toString()}`);
  const cliStatusJson = JSON.parse(cliStatus.stdout.toString());
  if (cliStatusJson.agents !== directStatus.agents || cliStatusJson.queued !== directStatus.queued || cliStatusJson.runs !== directStatus.runs) throw new Error("CLI status parity with statusService failed");
  const oldPamStoreDir = process.env.PAM_STORE_DIR;
  const oldPamLogDir = process.env.PAM_LOG_DIR;
  const parityLogDir = join(cwd, "logs");
  async function withExtensionEnv(fn: () => Promise<void>) {
    process.env.PAM_STORE_DIR = join(cwd, "mesh");
    process.env.PAM_LOG_DIR = parityLogDir;
    try { await fn(); } finally {
      if (oldPamStoreDir === undefined) delete process.env.PAM_STORE_DIR; else process.env.PAM_STORE_DIR = oldPamStoreDir;
      if (oldPamLogDir === undefined) delete process.env.PAM_LOG_DIR; else process.env.PAM_LOG_DIR = oldPamLogDir;
    }
  }
  async function extensionNotify(command: string, args = ""): Promise<string[]> { const notifications: string[] = []; await withExtensionEnv(async () => { await registeredCommands[command].handler(args, { hasUI: true, isIdle: () => true, ui: { notify(message: string) { notifications.push(message); } }, sessionManager: { getSessionFile: () => toolSessionPath } }); }); return notifications; }
  function cli(command: string[]): any { const result = Bun.spawnSync({ cmd: ["bun", "run", join(import.meta.dir, "cli.ts"), ...command, "--store", "mesh", "--json"], cwd, env: { ...process.env, PAM_LOG_DIR: parityLogDir } }); if (result.exitCode !== 0) throw new Error(`CLI ${command.join(" ")} failed: ${result.stderr.toString()}`); return JSON.parse(result.stdout.toString()); }
  const extensionNotifications = await extensionNotify("pam:status");
  if (!extensionNotifications[0]?.includes(`agents=${directStatus.agents}`)) throw new Error("extension status parity with statusService failed");
  const directSearch = await sessionFindService(svc, { root: toolSessionDir, query: "alpha", limit: 1, record: true }, { logDir: parityLogDir });
  const cliSearch = cli(["session", "find", "--root", toolSessionDir, "--query", "alpha", "--limit", "1", "--record", "--log-dir", parityLogDir]);
  const extensionSearch = await extensionNotify("pam:session-find", `alpha --root ${toolSessionDir} --limit 1 --record true`);
  if (directSearch.results.length !== toolSearch.details.results.length || cliSearch.results.length !== directSearch.results.length || !extensionSearch[0]?.includes("alpha")) throw new Error("session-find service/CLI/extension parity failed");
  const improved = await improveService(svc, { action: "note", note: "selftest service note", topic: "phase1" }, { logDir: parityLogDir, sessionPath: toolSessionPath });
  const cliImprove = cli(["improve", "note", "--note", "selftest cli note", "--topic", "phase1", "--session", toolSessionPath, "--log-dir", parityLogDir]);
  const extensionImprove = await extensionNotify("pam:improve", "note selftest extension note --topic phase1");
  const improveList = await improveService(svc, { action: "list", n: 3 }, { logDir: parityLogDir });
  if (!improved.record.id || !cliImprove.record.id || !extensionImprove[0]?.includes("Self-improvement note recorded") || improveList.entries.length < 3) throw new Error("improve service/CLI/extension parity failed");
  const protocol = await protocolService(svc, { action: "oracle", question: "route this?", kind: "decision" }, { logDir: parityLogDir, sessionPath: toolSessionPath });
  const cliProtocol = cli(["protocol", "oracle", "--question", "route cli?", "--kind", "decision", "--session", toolSessionPath, "--log-dir", parityLogDir]);
  const extensionProtocol = await extensionNotify("pam:protocol", "oracle --kind decision --question route-extension?");
  if (!protocol.record.id || protocol.record.type !== "oracle-routing" || cliProtocol.record.type !== "oracle-routing" || !extensionProtocol[0]?.includes("Oracle routing note recorded")) throw new Error("protocol service/CLI/extension parity failed");
  const directAnnotation = await annotateService(svc, { labels: ["parity"], severity: "info", note: "service mutation", sessionPath: toolSessionPath });
  const cliAnnotation = cli(["annotate", "--labels", "parity", "--note", "cli mutation", "--session", toolSessionPath]);
  const extensionAnnotation = await extensionNotify("pam:annotate", "--labels parity --note extension-mutation");
  if (!directAnnotation.id || !cliAnnotation.id || !extensionAnnotation[0]?.includes("Feedback annotation recorded")) throw new Error("annotate feedback service/CLI/extension parity failed");
  const auditOutDir = join(cwd, "audit-parity");
  const directAudit = await auditSessionService(svc, toolSessionPath, auditOutDir);
  const cliAudit = cli(["audit", "session", "--session", toolSessionPath, "--out-dir", auditOutDir]);
  const extensionAudit = await extensionNotify("pam:audit", `session --session ${toolSessionPath} --out-dir ${auditOutDir}`);
  if (!directAudit.path || !cliAudit.path || !extensionAudit[0]?.includes("Session audit generated")) throw new Error("audit service/CLI/extension parity failed");
  if (!buildThinkMessage("capture this").includes("capture this")) throw new Error("think message service coverage failed");
  const sessionPath = join(cwd, "phase3-session.jsonl");
  await writeFile(sessionPath, [
    { type: "session", version: 3, id: "phase3-session", timestamp: "2026-05-14T00:00:00.000Z", cwd },
    { type: "message", id: "u1", parentId: null, timestamp: "2026-05-14T00:00:01.000Z", message: { role: "user", content: "hello", timestamp: 0 } },
    { type: "message", id: "a1", parentId: "u1", timestamp: "2026-05-14T00:00:02.000Z", message: { role: "assistant", content: [{ type: "text", text: "hi" }, { type: "toolCall", id: "tc1", name: "read", arguments: { path: "secret" } }], usage: { totalTokens: 7, cost: { total: 0.01 } }, stopReason: "toolUse", timestamp: 0 } },
    { type: "message", id: "tr1", parentId: "a1", timestamp: "2026-05-14T00:00:03.000Z", message: { role: "toolResult", toolCallId: "tc1", toolName: "read", content: [{ type: "text", text: "tool result secret" }], isError: false, timestamp: 0 } },
    { type: "custom", id: "cx1", parentId: "tr1", timestamp: "2026-05-14T00:00:04.000Z", customType: "selftest", data: { ok: true } },
    { type: "custom_message", id: "cm1", parentId: "cx1", timestamp: "2026-05-14T00:00:05.000Z", customType: "selftest", content: "custom context", display: false },
    { type: "branch_summary", id: "bs1", parentId: "cm1", timestamp: "2026-05-14T00:00:06.000Z", fromId: "a1", summary: "branch" },
    { type: "compaction", id: "cp1", parentId: "bs1", timestamp: "2026-05-14T00:00:07.000Z", summary: "compact", firstKeptEntryId: "u1", tokensBefore: 123 },
    { type: "label", id: "l1", parentId: "cp1", timestamp: "2026-05-14T00:00:08.000Z", targetId: "a1", label: "checkpoint" },
    { type: "model_change", id: "m1", parentId: "l1", timestamp: "2026-05-14T00:00:09.000Z", provider: "test", modelId: "model" },
    { type: "thinking_level_change", id: "th1", parentId: "m1", timestamp: "2026-05-14T00:00:10.000Z", thinkingLevel: "high" },
    { type: "session_info", id: "si1", parentId: "th1", timestamp: "2026-05-14T00:00:11.000Z", name: "selftest" }
  ].map(x => JSON.stringify(x)).join("\n") + "\n{malformed\n");
  const parsed = await parsePiSession(sessionPath);
  if (parsed.rollup.customEntries !== 1 || parsed.rollup.customMessages !== 1 || parsed.rollup.branchSummaries !== 1 || parsed.rollup.compactions !== 1 || parsed.rollup.labels !== 1 || parsed.rollup.modelChanges !== 1 || parsed.rollup.thinkingLevelChanges !== 1 || parsed.rollup.parseErrors !== 1) throw new Error("phase3 parser rollup incomplete");
  const inquiry = await governanceRepo.createInquiry({ question: "what happened?", runId: task.runId, taskId: task.taskId, agentId: agent.agentId, sessionPath });
  const executedInquiry = await executeReadOnlyInquiry(store, inquiry.inquiryId);
  if (!executedInquiry.isolation.activePromptUnchanged || !executedInquiry.isolation.activeSessionUnchanged || !executedInquiry.isolation.queuesUnchanged || !executedInquiry.isolation.outputPathUnchanged) throw new Error("read-only inquiry invariants failed");
  await recordSemanticPiEvents(store, { stdout: '{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"secret output"}],"usage":{"totalTokens":3},"stopReason":"stop"}}\n{"type":"tool_execution_end","toolName":"read","isError":false,"result":"secret result"}\n{bad json\n', runId: task.runId, taskId: task.taskId, agentId: agent.agentId });
  const eventText2 = await Bun.file(store.eventsPath).text();
  if (eventText2.includes("secret output") || eventText2.includes("secret result")) throw new Error("semantic Pi events leaked content");
  const sessionAudit = await generateSessionAudit(store, sessionPath, join(cwd, "artifacts"));
  const runAudit = await generateRunAudit(store, task.runId, join(cwd, "artifacts"));
  if (!sessionAudit.audit.inquiryIsolation || !runAudit.audit.inquiryIsolation || !sessionAudit.audit.gates.length || !runAudit.audit.gates.length) throw new Error("audit/gate generation incomplete");
  const learning = await enqueueLearningsFromAudits(store, [sessionAudit.path, runAudit.path], join(cwd, "artifacts"));
  if (!learning.candidates.length || !learning.candidates[0].evidence.length || learning.candidates[0].proposal.mutationAllowedBeforeApproval !== false) throw new Error("learning queue did not aggregate safe candidates");
  const proposal = await createLearningProposal(store, learning.candidates[0].candidateId, join(cwd, "artifacts"));
  if (proposal.proposal.proposedChange.mutationPolicy !== "no-mutation-before-approval" || proposal.proposal.reviewerGate.status !== "pending" || !proposal.proposal.rollback.pointer) throw new Error("learning proposal lifecycle artifact unsafe");
  await transitionLearningProposal(store, proposal.proposal.proposalId, "approve", { reviewer: "selftest-reviewer", note: "selftest approval" });
  await transitionLearningProposal(store, proposal.proposal.proposalId, "record-action", { note: "selftest accepted action", actionType: "runbook", targetPaths: "~/.pi/agent/extensions/pam/README.md", evidence: "selftest-action" });
  const verifiedProposal = await transitionLearningProposal(store, proposal.proposal.proposalId, "verify", { commands: "bun run selftest", note: "selftest verification" });
  if (verifiedProposal.lifecycle !== "verified") throw new Error("learning proposal did not verify in Improvement Kit");
  const reportResult = await writeOperationalReport(store, { outDir: join(cwd, "reports"), budgetTokens: 100, budgetCost: 1 });
  if (reportResult.report.sourceOfTruth !== false || reportResult.report.status !== "projection-only" || !reportResult.report.meshHealth || !reportResult.report.learningImpact || JSON.stringify(reportResult.report).includes("hello") || JSON.stringify(reportResult.report).includes("secret")) throw new Error("operational report is unsafe or incomplete");
  const live = await buildLiveRunProjection(store, task.runId) as any;
  if (live.sourceOfTruth !== false || !Array.isArray(live.tasks) || JSON.stringify(live).includes("hello")) throw new Error("live run projection is unsafe or incomplete");
  const stressAgents = [];
  for (let i = 0; i < 3; i++) stressAgents.push(await runtimeRepo.ensureAgentRecord({ agentId: `stress-${i}`, role: "worker", maxDepth: 1 }));
  const stressTasks = [];
  for (const [i, a] of stressAgents.entries()) stressTasks.push(await runtimeRepo.createTaskAndRun({ agentId: a.agentId, prompt: `stress prompt ${i}` }));
  for (const t of stressTasks) await dispatchTask(store, t, stressAgents.find(a => a.agentId === t.agentId)!, { dryRun: true });
  const stressReplay = await store.replay();
  if (stressTasks.some(t => stressReplay.tasks[t.taskId]?.status !== "succeeded")) throw new Error("stress dispatch replay incomplete");
  return { ok: true, cwd, agentId: agent.agentId, taskId: task.taskId, attachmentId: attachment.attachmentId, annotationId: annotation.id, inquiryId: inquiry.inquiryId, operationalReportPath: reportResult.path, stressTasks: stressTasks.length };
} finally { process.chdir(oldCwd); if (oldSessionRoots === undefined) delete process.env.PAM_SESSION_ROOTS; else process.env.PAM_SESSION_ROOTS = oldSessionRoots; if (oldFakeSdkDispatch === undefined) delete process.env.PAM_FAKE_SDK_DISPATCH; else process.env.PAM_FAKE_SDK_DISPATCH = oldFakeSdkDispatch; if (oldPamStoreDirGlobal === undefined) delete process.env.PAM_STORE_DIR; else process.env.PAM_STORE_DIR = oldPamStoreDirGlobal; if (oldPamExtensionEnabled === undefined) delete process.env.PAM_EXTENSION_ENABLED; else process.env.PAM_EXTENSION_ENABLED = oldPamExtensionEnabled; await rm(cwd, { recursive: true, force: true }); }
}
