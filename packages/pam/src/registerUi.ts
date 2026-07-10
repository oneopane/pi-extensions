import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { access, readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { ackMessageService, auditGatesService, auditRunService, auditSessionService, buildPamFeedbackMessage, dispatchService, pamFeedbackService, interruptAgentService, linkArtifactService, pamProtocolFeedbackService, queueListService, readArtifactExcerptService, readMessageService, reportOperationsService, resumeAgentService, resumePamRefService, serviceContext, sessionFindService, showRunService, tailEventsService, validateSchemaService, reloadTypedRegistryService, listTypedRegistryAgentsService, showTypedRegistryAgentService, listTypedRegistryPromptsService, showTypedRegistryPromptService, listTypedRegistryPoliciesService, showTypedRegistryPolicyService, approveTypedAgentRevisionService, listProgramsService, showProgramService, reloadProgramRegistryService } from "./services";
import { getImprovementKit } from "@oneopane/shared/improvement";
import { parsePamObjectRef } from "./core/objects";
import { auditUsage, commandParts, getSessionPath, nonFlags, notify, pamUsage, refreshPamUi, sendCustom, serviceContextForPi, setStatus, snapshotLines, store, telemetry, usageFeedback, usageProtocol, usageSessionFind, value, withPamToolServiceContext } from "./registerSupport";
import { openPamObjectInspector } from "./ui/inspectView";
import { openManifestView, replayManifestFromUi } from "./ui/manifestView";
import { openPamPalette } from "./ui/objectShell";
import { cyclePamToolDisplayMode, getPamActivityFilter, getPamToolDisplayMode, listPamActivityFilters, listPamToolDisplayModes, pamStatusMessageRenderer, projectionMessageRenderer, setPamActivityFilter, setPamToolDisplayMode, type PamActivityFilter, type PamToolDisplayMode } from "./ui/renderers";
import { openLineageView } from "./ui/lineageView";
import { openTimelineView } from "./ui/timelineView";
import { openTopologyView } from "./ui/topologyView";
import { openPolicyTraceView } from "./ui/policyTraceView";
import { openRunWizard } from "./ui/runWizard";
import { openProgramWizard } from "./ui/programWizard";
import { openPamActionRunnerModal } from "./ui/actionRunnerModal";
import { openPamObjectList, isPamObjectType } from "./ui/objectList";
import { attentionProjectionService } from "./services/projections";
import { loadInvocationManifestService } from "./services/manifests";
import { getPamArgumentCompletions, getPamCompletionCache, refreshPamCompletionCache } from "./ui/completions";
import { openPamDashboardModal } from "./ui/dashboardView";
import { openPamLoopPicker, formatLoopPickerText } from "./ui/loopPickerView";
import { openPamLoopWatcher } from "./ui/loopWatcherView";
import { listPamLoopRuns } from "./ui/loopWatchModel";
import { openPamManualModal } from "./ui/manualView";
import { formatPamCommandHelp, PAM_TOP_LEVEL_COMMANDS, pamCommandByName, pamCommandDescription } from "./ui/commandMetadata";
import { pamFlowFacadeService } from "./facade/flowFacade";
import { pamJobsFacadeService } from "./facade/jobsFacade";
import { pamRegistryFacadeService } from "./facade/registryFacade";
import { pamRunFacadeService } from "./facade/runFacade";
import { pamDoctorFacadeService } from "./facade/doctorFacade";
import { pamScratchpadFacadeService } from "./facade/scratchpadFacade";

export function registerUi(pi: ExtensionAPI): void {
  if (typeof (pi as any).registerMessageRenderer === "function") {
    (pi as any).registerMessageRenderer("pam-status-snapshot", pamStatusMessageRenderer);
    (pi as any).registerMessageRenderer("pam-object-projection", projectionMessageRenderer);
  }

  async function refreshCompletionCache(ctx?: unknown): Promise<void> {
    await refreshPamCompletionCache(ctx ? serviceContextForPi(ctx) : serviceContext(store())).catch(() => undefined);
  }

  async function refreshCompletionCacheForContext(serviceCtx: ReturnType<typeof serviceContextForPi>): Promise<void> {
    await refreshPamCompletionCache(serviceCtx).catch(() => undefined);
  }

  function scheduleStartupRefresh(ctx: unknown): void {
    const serviceCtx = serviceContextForPi(ctx);
    const timer = setTimeout(() => {
      void (async () => {
        await refreshPamUi(ctx, serviceCtx, { cheap: true });
        void refreshCompletionCacheForContext(serviceCtx);
      })().catch(() => setStatus(ctx, "pam", "PAM: busy"));
    }, 0);
    if (typeof (timer as any).unref === "function") (timer as any).unref();
  }

  pi.on("session_start", async (event, ctx) => { setStatus(ctx, "pam", "PAM: loading…"); await telemetry("session_start", event, ctx); scheduleStartupRefresh(ctx); });
  pi.on("session_shutdown", async (event, ctx) => { await telemetry("session_shutdown", event, ctx); setStatus(ctx, "pam", "PAM: shutdown"); });
  pi.on("agent_start", (event, ctx) => telemetry("agent_start", event, ctx));
  pi.on("agent_end", (event, ctx) => telemetry("agent_end", event, ctx));
  pi.on("turn_start", (event, ctx) => telemetry("turn_start", event, ctx));
  pi.on("turn_end", (event, ctx) => telemetry("turn_end", event, ctx));
  pi.on("tool_execution_start", (event, ctx) => telemetry("tool_execution_start", event, ctx));
  pi.on("tool_execution_end", (event, ctx) => telemetry("tool_execution_end", event, ctx));

  function normalizeRunId(raw: string | undefined): string | undefined {
    if (!raw) return undefined;
    const ref = parsePamObjectRef(raw);
    return ref?.type === "run" ? ref.id : raw;
  }

  async function handleAudit(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args); const subcommand = parts[0] ?? "session"; const rest = parts.slice(1); const s = store();
    if (subcommand === "session") { const sessionPath = value(rest, "session") ?? getSessionPath(ctx); if (!sessionPath) { notify(ctx, "No current session path available. " + auditUsage(), "error"); return; } const result = await auditSessionService(serviceContext(s), sessionPath, value(rest, "out-dir") ?? "docs/plans/persistent-agent-mesh-audit-learning/artifacts"); notify(ctx, `Session audit generated: ${result.path}`, "success"); return; }
    if (subcommand === "run") { const runId = value(rest, "run"); if (!runId) { notify(ctx, "Missing --run. " + auditUsage(), "error"); return; } const result = await auditRunService(serviceContext(s), runId, value(rest, "out-dir") ?? "docs/plans/persistent-agent-mesh-audit-learning/artifacts"); notify(ctx, `Run audit generated: ${result.path}`, "success"); return; }
    if (subcommand === "gates") { const artifact = value(rest, "artifact"); if (!artifact) { notify(ctx, "Missing --artifact. " + auditUsage(), "error"); return; } const audit = JSON.parse(await readFile(artifact, "utf8")); const gates = await auditGatesService(audit); const failed = gates.filter((g: any) => g.status === "fail"); notify(ctx, `Gate evaluation: ${failed.length ? "FAIL" : "PASS"} (${gates.map((g: any) => `${g.gateId}:${g.status}`).join(", ")})`, failed.length ? "error" : "success"); return; }
    if (subcommand === "report") { const result = await reportOperationsService(serviceContext(s), { outDir: value(rest, "out-dir") ?? "docs/plans/persistent-agent-mesh-audit-learning/artifacts" }); notify(ctx, `Operational report generated: ${result.path}`, "success"); return; }
    if (subcommand === "live") { const runId = normalizeRunId(value(rest, "run")); if (!runId) { notify(ctx, "Missing --run. " + auditUsage(), "error"); return; } const projection = await showRunService(serviceContext(s), runId, true) as any; notify(ctx, `Run ${runId}: ${projection.run?.status ?? "unknown"}; tasks=${projection.tasks?.length ?? 0}; sourceOfTruth=false`, "info"); return; }
    notify(ctx, auditUsage(), "error");
  }
  async function handleAnnotate(args: unknown, ctx: any, options: { trailingNoteDefault?: boolean } = {}): Promise<void> {
    const parts = commandParts(args); const positional = nonFlags(parts);
    const labelsRaw = value(parts, "labels") ?? "operator";
    const severityRaw = value(parts, "severity") ?? "info";
    const note = value(parts, "note") ?? positional.join(" ");
    if (!note) { notify(ctx, "Usage: /pam fb annotate --note <text> [--labels a,b] [--severity info|warn|error|critical] [--classification GAP|FIX|learning|note] [--run id] [--task id] [--agent id] [--artifacts a,b] [trailing note...]", "error"); return; }
    const sessionPath = value(parts, "session") ?? getSessionPath(ctx);
    const labels = labelsRaw.split(",").filter(Boolean);
    const runId = value(parts, "run"); const taskId = value(parts, "task"); const agentId = value(parts, "agent"); const artifactIds = value(parts, "artifacts")?.split(",").filter(Boolean);
    const target = runId ? { type: "run", id: runId } : taskId ? { type: "task", id: taskId } : agentId ? { type: "agent", id: agentId } : sessionPath ? { type: "session", id: sessionPath } : undefined;
    const kitRecord = await getImprovementKit(pi).feedback.record({ domain: "pam", category: "annotation", kind: "annotation", title: value(parts, "classification") ?? labels[0], body: note, labels, severity: severityRaw as any, target, evidence: artifactIds?.map(id => `artifact:${id}`) as any, sessionPath, source: { type: "user", id: "pi-user" } });
    notify(ctx, `Feedback annotation recorded: ${kitRecord.id}`, "success");
  }
  async function handleSessionFind(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args); const query = value(parts, "query") ?? nonFlags(parts).join(" "); if (!query) { notify(ctx, usageSessionFind(), "error"); return; }
    const result = await sessionFindService(serviceContext(store()), { query, root: value(parts, "root"), since: value(parts, "since"), limit: Number(value(parts, "limit", "10")), maxFiles: Number(value(parts, "max-files", "300")), maxBytesPerFile: Number(value(parts, "max-bytes-per-file", String(256 * 1024))), record: parts.includes("--record") && value(parts, "record") !== "false" }, { actorId: "pi-user" });
    notify(ctx, result.results.length ? result.results.map((m: any, i) => `${i + 1}. score=${m.score} coverage=${m.coverage} ${m.modifiedAt}\n${m.path}:${m.line}\nterms=${m.matchedTerms.join(",")}\nL${m.line}: ${m.snippet}`).join("\n\n") : "No matching sessions found.", result.results.length ? "info" : "error");
  }
  async function handleImprove(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args); const sub = parts[0] ?? "list"; const rest = parts.slice(1); const log = { sessionPath: getSessionPath(ctx), actorId: "pi-user" };
    if (sub === "note") { const note = value(rest, "note") ?? nonFlags(rest).join(" "); if (!note) { notify(ctx, usageFeedback(), "error"); return; } const result = await pamFeedbackService(serviceContext(store()), { action: "note", note, topic: value(rest, "topic"), sessionPath: value(rest, "session"), evidence: value(rest, "evidence")?.split(",").filter(Boolean) ?? [] }, log); notify(ctx, `Feedback note recorded: ${result.record.id}`, "success"); return; }
    if (sub === "decision") { const decision = value(rest, "decision"); const reason = value(rest, "reason"); const topic = value(rest, "topic"); if (!decision || !reason || !topic) { notify(ctx, usageFeedback(), "error"); return; } const result = await pamFeedbackService(serviceContext(store()), { action: "decision", topic, decision, reason, evidence: value(rest, "evidence")?.split(",").filter(Boolean) ?? [], sessionPath: value(rest, "session") }, log); notify(ctx, `Decision recorded: ${result.record.id}`, "success"); return; }
    if (sub === "list") { const result = await pamFeedbackService(serviceContext(store()), { action: "list", n: Number(value(rest, "n", "10")) }, log); const topic = value(rest, "topic"); const records = topic ? result.records.filter((r: any) => r.title === topic) : result.records; notify(ctx, records.map((r: any) => `${r.id ?? "?"} ${r.kind ?? "?"} ${r.title ? `[${r.title}] ` : ""}${String(r.body ?? "").split("\n")[0]}`).join("\n") || "No feedback records yet.", "info"); return; }
    notify(ctx, usageFeedback(), "error");
  }
  async function handleProtocol(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args); const sub = parts[0] ?? "discuss"; const rest = parts.slice(1); const log = { sessionPath: getSessionPath(ctx), actorId: "pi-user" };
    if (sub === "discuss") { const topic = rest[0] && !rest[0].startsWith("--") ? rest[0] : value(rest, "topic") ?? "general"; const notes = value(rest, "notes") ?? nonFlags(rest.slice(topic === rest[0] ? 1 : 0)).join(" "); if (!notes) { notify(ctx, usageProtocol(), "error"); return; } const result = await pamProtocolFeedbackService(serviceContext(store()), { action: "discuss", topic, notes, sessionPath: value(rest, "session"), evidence: value(rest, "evidence")?.split(",").filter(Boolean) ?? [] }, log); notify(ctx, `Protocol feedback recorded: ${result.record.id}`, "success"); return; }
    if (sub === "iteration") { const result = await pamProtocolFeedbackService(serviceContext(store()), { action: "iteration", workerIterations: Number(value(rest, "worker", "0")), validatorIterations: Number(value(rest, "validator", "0")), reason: value(rest, "reason") ?? nonFlags(rest).join(" "), sessionPath: value(rest, "session") }, log); notify(ctx, `Iteration protocol feedback recorded: ${result.record.id}`, "success"); return; }
    if (sub === "oracle") { const question = value(rest, "question") ?? nonFlags(rest).join(" "); if (!question) { notify(ctx, usageProtocol(), "error"); return; } const result = await pamProtocolFeedbackService(serviceContext(store()), { action: "oracle", kind: value(rest, "kind") ?? "decision", question, evidence: value(rest, "evidence")?.split(",").filter(Boolean) ?? [], sessionPath: value(rest, "session") }, log); notify(ctx, `Oracle routing feedback recorded: ${result.record.id}`, "success"); return; }
    if (sub === "parallel") { const result = await pamProtocolFeedbackService(serviceContext(store()), { action: "parallel", planId: value(rest, "plan-id"), items: value(rest, "items")?.split(",").filter(Boolean) ?? nonFlags(rest), sessionPath: value(rest, "session") }, log); notify(ctx, `Parallelization feedback recorded: ${result.record.id}`, "success"); return; }
    notify(ctx, usageProtocol(), "error");
  }
  async function handleThink(args: unknown, ctx: any): Promise<void> {
    const feedback = String(args ?? "").trim();
    if (!feedback) { notify(ctx, "Usage: /pam fb think <freeform feedback/request>", "error"); return; }
    const idle = typeof ctx.isIdle === "function" ? ctx.isIdle() : true;
    if (!idle) { notify(ctx, "Agent is busy; queueing PAM thinking as follow-up.", "info"); }
    pi.sendUserMessage(buildPamFeedbackMessage(feedback), idle ? undefined : { deliverAs: "followUp" });
  }
  async function handleStatus(args: unknown, ctx: any): Promise<void> {
    const snapshot = await refreshPamUi(ctx);
    const lines = snapshotLines(snapshot);
    
    // Add backend and migration info
    const backendKind = store().getBackendKind();
    const backendCapabilities = store().getBackendCapabilities();
    lines.push(``);
    lines.push(`Backend: ${backendKind}`);
    if (backendCapabilities) {
      lines.push(`  Capabilities: transactional=${backendCapabilities.transactional}, projectionTables=${backendCapabilities.projectionTables}, staleLockRecovery=${backendCapabilities.staleLockRecovery}`);
    }
    
    // Add migration readiness check
    try {
      const { checkMigrationStatus } = await import("./core/storage/sqliteMigration");
      const status = await checkMigrationStatus({ root: store().root, cwd: store().cwd });
      if (status.json?.exists && !status.sqlite?.exists) {
        lines.push(``);
        lines.push(`⚠️  JSON store detected (will not auto-migrate).`);
        lines.push(`   New stores now default to SQLite.`);
        lines.push(`   To migrate this store: /pam sqlite migrate --backup <dir>`);
        lines.push(`   To force SQLite backend: PAM_STORE_BACKEND=sqlite`);
        lines.push(`   To keep using JSON: PAM_STORE_BACKEND=json`);
      } else if (status.verification && !status.verification.ok) {
        lines.push(``);
        lines.push(`⚠️  Migration mismatch detected between JSON and SQLite`);
        lines.push(`   Run: /pam sqlite verify to check consistency`);
      }
    } catch (error) {
      // Migration check failed, don't block status display
    }
    
    if (commandParts(args).includes("--events")) { const events = await tailEventsService(serviceContext(store()), 10); lines.push(...events.map((event: any) => `${event.generatedAt ?? ""} ${event.eventType ?? event.type ?? "event"}`)); }
    notify(ctx, `PAM status: agents=${snapshot.counts.agents} runs=${snapshot.counts.runs} queued=${snapshot.counts.queued} running=${snapshot.counts.running} backend=${backendKind}\n${lines.join("\n")}`, "info");
    sendCustom(pi, ctx, "pam-status-snapshot", `q=${snapshot.counts.queued}/${snapshot.queue.outbox} run=${snapshot.counts.running} gate=${snapshot.gateState?.status ?? "none"} backend=${snapshot.backend}`, snapshot);
  }
  function auditBranchServiceContext(args: unknown, ctx: any) {
    const parts = commandParts(args);
    const branch = parts.includes("--all-branches") || value(parts, "branch") === "all" ? "all" as const : "active" as const;
    const base = serviceContextForPi(ctx);
    return branch === "all" ? { ...base, branch } : base;
  }
  async function handleInspect(args: unknown, ctx: any): Promise<void> {
    const refText = nonFlags(commandParts(args))[0];
    const ref = refText ? parsePamObjectRef(refText) : undefined;
    if (!ref) { notify(ctx, "Usage: /pam inspect <ref> [--branch all|--all-branches] (for example /pam inspect run:<id>)", "error"); return; }
    await openPamObjectInspector(pi, ctx, auditBranchServiceContext(args, ctx), ref);
  }
  async function handleManifest(args: unknown, ctx: any): Promise<void> {
    const manifestId = nonFlags(commandParts(args))[0];
    if (!manifestId) { notify(ctx, "Usage: /pam manifest <id>", "error"); return; }
    await openManifestView(pi, ctx, serviceContextForPi(ctx), manifestId.replace(/^manifest:/, ""));
  }
  async function handleReplay(args: unknown, ctx: any): Promise<void> {
    const manifestId = nonFlags(commandParts(args))[0];
    if (!manifestId) { notify(ctx, "Usage: /pam replay <manifest>", "error"); return; }
    await replayManifestFromUi(pi, ctx, serviceContextForPi(ctx), manifestId.replace(/^manifest:/, ""));
  }
  function refArg(args: unknown, usage: string, ctx: any) { const text = nonFlags(commandParts(args))[0]; const ref = text ? parsePamObjectRef(text) : undefined; if (!ref) notify(ctx, usage, "error"); return ref; }
  async function handleTopology(args: unknown, ctx: any): Promise<void> { const ref = refArg(args, "Usage: /pam topology <ref> [--branch all|--all-branches]", ctx); if (ref) await openTopologyView(pi, ctx, auditBranchServiceContext(args, ctx), ref); }
  async function handleTimeline(args: unknown, ctx: any): Promise<void> { const ref = refArg(args, "Usage: /pam timeline <ref> [--branch all|--all-branches]", ctx); if (ref) await openTimelineView(pi, ctx, auditBranchServiceContext(args, ctx), ref); }
  async function handleLineage(args: unknown, ctx: any): Promise<void> { const ref = refArg(args, "Usage: /pam lineage <ref> [--branch all|--all-branches]", ctx); if (ref) await openLineageView(pi, ctx, auditBranchServiceContext(args, ctx), ref); }
  async function handleExplainPolicy(args: unknown, ctx: any): Promise<void> { const ref = refArg(args, "Usage: /pam explain-policy <ref>", ctx); if (ref) await openPolicyTraceView(pi, ctx, serviceContextForPi(ctx), ref); }
  async function handleAttention(_args: unknown, ctx: any): Promise<void> {
    const serviceCtx = serviceContext(store());
    const items = await attentionProjectionService(serviceCtx, { limit: 25 });
    if (!items.length) { notify(ctx, "PAM attention is clear.", "info"); return; }
    if (ctx?.hasUI && typeof ctx.ui?.select === "function") {
      const labels = items.map(item => `${item.severity ?? "info"}/${item.status ?? "open"} ${item.ref.type}:${item.ref.id} · ${item.title}`);
      const selected = await ctx.ui.select("PAM Attention", labels);
      const projection = items[labels.indexOf(selected)];
      if (projection) await openPamObjectInspector(pi, ctx, serviceCtx, projection.ref);
      return;
    }
    notify(ctx, [`PAM Attention (${items.length})`, ...items.slice(0, 10).map(item => `${item.severity ?? "info"}/${item.status ?? "open"} ${item.ref.type}:${item.ref.id} ${item.title}`)].join("\n"), "info");
  }
  async function handleMonitor(args: unknown, ctx: any): Promise<void> {
    const parts = nonFlags(commandParts(args));
    let raw = parts[0] ?? value(commandParts(args), "run");
    if (!raw) {
      const state = await store().load();
      const latest = Object.values(state.runs).sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt))).find((run: any) => run.status === "running" || run.status === "open") ?? Object.values(state.runs).sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
      raw = latest?.runId;
    }
    if (!raw) { notify(ctx, "Usage: /pam monitor [run:<id>|invocation:<id>|programRun:<id>|agentSessionBinding:<id>|<run-id>]", "error"); return; }
    const ref = parsePamObjectRef(raw) ?? { type: "run" as const, id: raw };
    if (!["run", "invocation", "programRun", "agentSessionBinding"].includes(ref.type)) { notify(ctx, "Monitor supports run, invocation, programRun, or agentSessionBinding refs.", "error"); return; }
    await openPamObjectInspector(pi, ctx, serviceContextForPi(ctx), ref);
  }
  function parseDiffRef(text: string) { return parsePamObjectRef(text) ?? ({ type: "manifest" as const, id: text.replace(/^manifest:/, "") }); }
  async function handleDiff(args: unknown, ctx: any): Promise<void> {
    const [aText, bText] = nonFlags(commandParts(args));
    if (!aText || !bText) { notify(ctx, "Usage: /pam diff <manifestA|revisionA> <manifestB|revisionB>", "error"); return; }
    const a = parseDiffRef(aText); const b = parseDiffRef(bText);
    if (a.type === "manifest" && b.type === "manifest") {
      const serviceCtx = serviceContextForPi(ctx);
      const [ma, mb] = await Promise.all([loadInvocationManifestService(serviceCtx, a.id), loadInvocationManifestService(serviceCtx, b.id)]);
      const lines = [`Manifest diff ${a.id} ↔ ${b.id}`, `policy: ${ma.policyId} → ${mb.policyId}`, `model: ${ma.modelId ?? "unknown"} → ${mb.modelId ?? "unknown"}`, `revision: ${ma.revisionId} → ${mb.revisionId}`, `inputHash: ${ma.inputHash} → ${mb.inputHash}`, `tools: ${ma.availableTools.join(",")} → ${mb.availableTools.join(",")}`];
      notify(ctx, lines.join("\n"), "info"); return;
    }
    if (a.type === "revision" && b.type === "revision") {
      const state = await store().load();
      const ra = state.typedAgentRevisions?.[a.id]; const rb = state.typedAgentRevisions?.[b.id];
      if (!ra || !rb) { notify(ctx, `Unknown revision(s): ${!ra ? a.id : ""} ${!rb ? b.id : ""}`.trim(), "error"); return; }
      notify(ctx, [`Revision diff ${a.id} ↔ ${b.id}`, `agent: ${ra.agentId} → ${rb.agentId}`, `status: ${ra.status} → ${rb.status}`, `sourceHash: ${ra.sourceHash} → ${rb.sourceHash}`, `description: ${(ra as any).description ?? ""} → ${(rb as any).description ?? ""}`].join("\n"), "info"); return;
    }
    notify(ctx, `Unsupported PAM diff pair: ${a.type} ↔ ${b.type}. Supported: manifest↔manifest, revision↔revision.`, "warning");
  }
  async function handleSearch(args: unknown, ctx: any): Promise<void> { const query = nonFlags(commandParts(args)).join(" "); await openPamObjectList(pi, ctx, serviceContextForPi(ctx), { mode: "search", query }); }
  async function handleBrowse(args: unknown, ctx: any): Promise<void> { const parts = nonFlags(commandParts(args)); const type = parts[0]; if (!isPamObjectType(type)) { notify(ctx, "Usage: /pam browse <run|task|invocation|manifest|agent|revision|policy|program|artifact|flowGraph|attentionItem|programRun|nodeRun|checkpoint|budgetLedger|contextHandle|observation|agentSessionBinding> [query]", "error"); return; } await openPamObjectList(pi, ctx, serviceContextForPi(ctx), { mode: "browse", type, query: parts.slice(1).join(" ") || undefined }); }
  async function handlePamPalette(_args: unknown, ctx: any): Promise<void> { await openPamPalette(pi, ctx, serviceContextForPi(ctx)); }
  async function handleQueue(_args: unknown, ctx: any): Promise<void> { const tasks = await queueListService(serviceContext(store())); notify(ctx, tasks.length ? tasks.map((t: any) => `${t.taskId} ${t.agentId} ${t.status}`).join("\n") : "PAM queue is empty.", "info"); }
  async function handleRun(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args);
    const runId = normalizeRunId(value(parts, "run"));
    if (parts.includes("--run") && !runId) { notify(ctx, "Usage: /pam run show <run-id> or /pam run --run <run-id>", "error"); return; }
    if (runId) { notify(ctx, `Opening PAM run projection for ${runId}`, "info"); await openPamObjectInspector(pi, ctx, serviceContext(store()), { type: "run", id: runId }); return; }
    if (parts[0] === "program") {
      const rest = parts.slice(1);
      const inputText = value(rest, "input");
      let parsedInput: unknown;
      if (inputText) { try { parsedInput = JSON.parse(inputText); } catch (error) { notify(ctx, `Invalid --input JSON: ${error instanceof Error ? error.message : String(error)}`, "error"); return; } }
      const timeoutMs = value(rest, "timeout-ms") ?? value(rest, "timeout");
      await openProgramWizard(pi, ctx, serviceContextForPi(ctx), { program: value(rest, "path") ? undefined : nonFlags(rest)[0], path: value(rest, "path"), input: parsedInput, policy: value(rest, "policy"), model: value(rest, "model"), timeoutMs: timeoutMs ? Number(timeoutMs) : undefined, mode: value(rest, "mode") as any, context: value(rest, "context"), artifacts: value(rest, "artifacts")?.split(",").filter(Boolean) });
      await refreshCompletionCache();
      return;
    }
    const inputText = value(parts, "input");
    let parsedInput: unknown;
    if (inputText) { try { parsedInput = JSON.parse(inputText); } catch (error) { notify(ctx, `Invalid --input JSON: ${error instanceof Error ? error.message : String(error)}`, "error"); return; } }
    const timeoutMs = value(parts, "timeout-ms") ?? value(parts, "timeout");
    await openRunWizard(pi, ctx, serviceContextForPi(ctx), { agent: nonFlags(parts)[0], input: parsedInput, policy: value(parts, "policy"), model: value(parts, "model"), timeoutMs: timeoutMs ? Number(timeoutMs) : undefined, mode: value(parts, "mode") as any, context: value(parts, "context"), artifacts: value(parts, "artifacts")?.split(",").filter(Boolean) });
    await refreshCompletionCache();
  }
  async function handleCompactRun(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args); const positional = nonFlags(parts); const svc = serviceContext(store());
    let target = value(parts, "target"); let task = value(parts, "task");
    if (!target) {
      const first = positional[0];
      const agents = await listTypedRegistryAgentsService(svc);
      const known = new Set(agents.map((agent: any) => agent.id));
      if (first && known.has(first)) { target = first; task ??= positional.slice(1).join(" "); }
      else {
        const freeform = positional.join(" ");
        const route = await pamRegistryFacadeService(svc, { action: "route" });
        notify(ctx, freeform ? `No known PAM target '${first ?? ""}' for /pam run. Freeform requests need a target or routing clarification. Try /pam route, /pam run --target <agent> <task>, or /pam flow preview <workflow>.\n${route.content[0].text}` : "Usage: /pam run <known-agent> <task> [--background] or /pam run --target <agent> <task>", freeform ? "info" : "error");
        return;
      }
    } else task ??= positional.join(" ");
    const result = await pamRunFacadeService(svc, { target, input: task || {}, inputMode: task ? "text" : "auto", execution: parts.includes("--background") || parts.includes("--bg") ? "background" : "sync" });
    notify(ctx, result.content[0].text, "info");
  }
  async function handleCompactFlow(args: unknown, ctx: any): Promise<void> { const parts = commandParts(args); const action = (["preview", "run", "draft"].includes(parts[0]) ? parts.shift() : "preview") as any; const spec = parts.join(" "); if (!spec) { notify(ctx, "Usage: /pam flow [preview|run|draft] <workflow spec>", "error"); return; } const result = await pamFlowFacadeService(serviceContext(store()), { mode: "natural", action, spec }); notify(ctx, result.content[0].text, "info"); }
  async function handleCompactScratchpad(args: unknown, ctx: any): Promise<void> {
    const usage = "Usage: /pam scratchpad preview|run --source-file <path> [--input <json>] [--mode read|verify|write] [--policy <id>] [--preview-hash <hash>] [--timeout-ms n] | /pam scratchpad show <programRunId> [--max-bytes n]";
    const parts = commandParts(args);
    const positional = nonFlags(parts);
    const first = parts[0];
    const action = (first === "preview" || first === "run" || first === "show") ? first : "show";
    const rest = action === first ? parts.slice(1) : parts;
    const restPositional = action === first ? positional.slice(1) : positional;

    if (action === "show") {
      const programRunId = restPositional[0] ?? value(rest, "program-run") ?? value(rest, "programRun") ?? value(rest, "run");
      if (!programRunId) { notify(ctx, usage, "error"); return; }
      const maxBytesText = value(rest, "max-bytes") ?? value(rest, "maxBytes");
      const result = await pamScratchpadFacadeService(serviceContext(store()), { action: "show", programRunId: programRunId.replace(/^programRun:/, ""), maxBytes: maxBytesText ? Number(maxBytesText) : undefined });
      notify(ctx, result.content[0].text, (result.details as any).status === "missing" ? "error" : "info");
      return;
    }

    const sourceFile = value(rest, "source-file") ?? value(rest, "sourceFile") ?? value(rest, "file");
    let source = value(rest, "source");
    if (!source && sourceFile) {
      try { source = await readFile(sourceFile, "utf8"); }
      catch (error) { notify(ctx, `Could not read --source-file ${sourceFile}: ${error instanceof Error ? error.message : String(error)}`, "error"); return; }
    }
    if (!source) { notify(ctx, usage, "error"); return; }
    const policy = value(rest, "policy");
    const mode = value(rest, "mode") as any;
    if (action === "preview") {
      const result = await pamScratchpadFacadeService(serviceContext(store()), { action: "preview", source, policy, mode });
      notify(ctx, result.content[0].text, (result.details as any).ok === false ? "error" : "info");
      return;
    }

    const inputText = value(rest, "input");
    let parsedInput: unknown;
    if (inputText !== undefined) {
      try { parsedInput = JSON.parse(inputText); }
      catch (error) { notify(ctx, `Invalid --input JSON: ${error instanceof Error ? error.message : String(error)}`, "error"); return; }
    }
    const timeoutMsText = value(rest, "timeout-ms") ?? value(rest, "timeout");
    const result = await pamScratchpadFacadeService(serviceContext(store()), {
      action: "run",
      source,
      input: parsedInput,
      name: value(rest, "name"),
      policy,
      mode,
      timeoutMs: timeoutMsText ? Number(timeoutMsText) : undefined,
      previewHash: value(rest, "preview-hash") ?? value(rest, "previewHash")
    });
    const status = (result.details as any).status;
    notify(ctx, result.content[0].text, ["failed", "blocked", "timeout", "cancelled", "output_invalid"].includes(status) ? "error" : "info");
  }
  async function handleCompactJobs(args: unknown, ctx: any): Promise<void> { const parts = commandParts(args); const action = (parts[0] as any) || "list"; const trailingReason = parts.slice(2).join(" ") || undefined; const result = await pamJobsFacadeService(serviceContext(store()), { action, id: parts[1], reason: value(parts, "reason") ?? trailingReason, mode: value(parts, "mode") as any } as any); notify(ctx, result.content[0].text, "info"); }
  async function handleWork(args: unknown, ctx: any): Promise<void> {
    const usage = "Usage: /pam work route [request...] | run <target> [task...] | background <target> [task...] | flow preview|run <spec> | monitor [ref] | jobs [action] | status";
    const parts = commandParts(args);
    const mode = parts[0] ?? "status";
    const rest = parts.slice(1);
    if (mode === "help" || mode === "--help" || mode === "-h") { notify(ctx, usage, "info"); return; }
    if (mode === "status") return handleStatus(rest.join(" "), ctx);
    if (mode === "jobs") return handleCompactJobs(rest.join(" "), ctx);
    if (mode === "monitor") return handleMonitor(rest.join(" "), ctx);
    if (mode === "route") {
      const result = await pamRegistryFacadeService(serviceContext(store()), { action: "route" });
      const request = nonFlags(rest).join(" ");
      notify(ctx, request ? `PAM work route for: ${request}\n${result.content[0].text}` : result.content[0].text, "info");
      return;
    }
    if (mode === "run" || mode === "background" || mode === "bg") {
      const target = value(rest, "target") ?? nonFlags(rest)[0];
      if (!target) { notify(ctx, usage, "error"); return; }
      const task = value(rest, "task") ?? nonFlags(rest).slice(value(rest, "target") ? 0 : 1).join(" ");
      const result = await pamRunFacadeService(serviceContext(store()), { target, input: task || {}, inputMode: task ? "text" : "auto", execution: mode === "run" ? "sync" : "background", policy: value(rest, "policy"), model: value(rest, "model"), timeoutMs: Number(value(rest, "timeout-ms", "0")) || undefined });
      notify(ctx, result.content[0].text, "info");
      return;
    }
    if (mode === "flow") {
      const first = rest[0];
      const action = (first && ["preview", "run", "draft"].includes(first) ? rest.shift() : "preview") as any;
      const spec = rest.join(" ");
      if (!spec) { notify(ctx, usage, "error"); return; }
      const result = await pamFlowFacadeService(serviceContext(store()), { mode: "natural", action, spec });
      notify(ctx, result.content[0].text, "info");
      return;
    }
    notify(ctx, usage, "error");
  }
  async function handleCompactDoctor(args: unknown, ctx: any): Promise<void> { const parts = commandParts(args); const scope = (value(parts, "scope") ?? nonFlags(parts)[0]) as any; const result = await pamDoctorFacadeService(serviceContext(store()), { scope: scope || "all", id: value(parts, "id"), fix: (value(parts, "fix") as any) ?? "none", format: (value(parts, "format") as any) ?? "summary" }); notify(ctx, result.content[0].text, (result.details as any).severity === "error" ? "error" : "info"); }
  async function handleDispatch(args: unknown, ctx: any): Promise<void> { const parts = commandParts(args); const dryRunValue = value(parts, "dry-run"); const result = await dispatchService(serviceContext(store()), { taskId: value(parts, "task"), dryRun: parts.includes("--dry-run") && dryRunValue !== "false", timeoutMs: Number(value(parts, "timeout-ms", "0")) || undefined }); const summary = result as any; notify(ctx, `Dispatch ${summary.status ?? summary.exitCode ?? "complete"}: ${summary.summary ?? summary.outputRef ?? "complete"}`, summary.status === "failed" || summary.exitCode === 1 ? "error" : "success"); await refreshCompletionCache(); }
  async function handleArtifact(args: unknown, ctx: any): Promise<void> { const parts = commandParts(args); const sub = parts[0] ?? "link"; const rest = parts.slice(1); if (sub === "excerpt") { const result = await readArtifactExcerptService(serviceContext(store()), { path: value(rest, "path") ?? nonFlags(rest)[0], artifactId: value(rest, "id"), maxBytes: Number(value(rest, "max-bytes", "0")) || undefined, verifySha256: value(rest, "sha256") ?? value(rest, "verify-sha256") }); notify(ctx, result.excerpt ?? `Artifact ${result.path} is ${result.policyDecision}; metadata only.`, "info"); return; } if (sub !== "link") { notify(ctx, "Usage: /pam artifact link --path path [--type type] | /pam artifact excerpt --path path [--max-bytes n] [--sha256 hash]", "error"); return; } const path = value(rest, "path") ?? nonFlags(rest)[0]; if (!path) { notify(ctx, "Usage: /pam artifact link --path path [--type type]", "error"); return; } const result = await linkArtifactService(serviceContext(store()), { path, artifactId: value(rest, "id"), artifactType: value(rest, "type"), mimeType: value(rest, "mime") }); notify(ctx, `Artifact linked: ${result.artifactId} ${result.policyDecision ?? "allowed"}`, "success"); await refreshCompletionCache(); }
  async function handleDashboard(_args: unknown, ctx: any): Promise<void> { const serviceCtx = serviceContextForPi(ctx); const snapshot = await refreshPamUi(ctx, serviceCtx); await openPamDashboardModal(pi, ctx, serviceCtx, snapshot, () => refreshPamUi(ctx, serviceCtx)); }
  async function handleLoop(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args);
    const sub = parts[0];
    const serviceCtx = serviceContextForPi(ctx);
    if (!sub) { await openPamLoopPicker(pi, ctx, serviceCtx); return; }
    if (sub === "list") {
      const loops = await listPamLoopRuns(serviceCtx, { limit: Number(value(parts.slice(1), "limit", "30")), includeCompleted: true });
      notify(ctx, formatLoopPickerText(loops), loops.length ? "info" : "warning");
      return;
    }
    if (sub === "watch") {
      const raw = nonFlags(parts.slice(1))[0];
      const ref = raw ? parsePamObjectRef(raw) : undefined;
      const programRunId = ref?.type === "programRun" ? ref.id : raw?.replace(/^programRun:/, "");
      if (!programRunId) { notify(ctx, "Usage: /pam loop watch programRun:<id> (or /pam loop watch <id>)", "error"); return; }
      await openPamLoopWatcher(pi, ctx, serviceCtx, programRunId);
      return;
    }
    notify(ctx, "Usage: /pam loop | /pam loop list [--limit n] | /pam loop watch programRun:<id>", "error");
  }
  async function handleManual(_args: unknown, ctx: any): Promise<void> { await openPamManualModal(ctx); }
  async function handleSchema(args: unknown, ctx: any): Promise<void> { const parts = commandParts(args); const sub = parts[0] ?? "validate"; const directFlags = sub.startsWith("--"); const rest = sub === "validate" ? parts.slice(1) : parts; if (sub !== "validate" && !directFlags) { notify(ctx, "Usage: /pam schema validate [--schema path] [--artifact path] [--definition name]", "error"); return; } const result = await validateSchemaService(serviceContext(store()), { schemaPath: value(rest, "schema"), artifactPath: value(rest, "artifact"), definition: value(rest, "definition") }); notify(ctx, result.ok ? `Schema validation passed: ${result.schemaPath}` : `Schema validation failed:\n${result.errors.join("\n")}`, result.ok ? "success" : "error"); }
  function filterRegistryRows<T extends { id?: string; description?: string }>(rows: T[], query?: string): T[] { if (!query) return rows; const q = query.toLowerCase(); return rows.filter(row => String(row.id ?? "").toLowerCase().includes(q) || String(row.description ?? "").toLowerCase().includes(q)); }
  async function confirmIfAvailable(ctx: any, title: string, message: string): Promise<boolean> { const ui = ctx?.ui; if (ctx?.hasUI && typeof ui?.confirm === "function") return Boolean(await ui.confirm(title, message)); return true; }
  async function handleRegistry(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args); const sub = parts[0] ?? "help"; const rest = parts.slice(1); const svc = serviceContext(store());
    if (sub === "reload") { const result = await reloadTypedRegistryService(svc, { cwd: value(rest, "cwd"), projectRoot: value(rest, "project-root"), globalRoot: value(rest, "global-root") }); const programs = await reloadProgramRegistryService(svc, { cwd: value(rest, "cwd"), projectRoot: value(rest, "project-root"), globalRoot: value(rest, "global-root") }); notify(ctx, `Registry reloaded: agents=${result.agents.length} prompts=${result.prompts.length} policies=${result.policies.length} programs=${programs.programs.length} errors=${result.errors.length + programs.errors.length}`, result.errors.length || programs.errors.length ? "warning" : "success"); await refreshCompletionCache(); return; }
    if (sub === "agents") { const query = nonFlags(rest).join(" ") || undefined; const agents = filterRegistryRows(await listTypedRegistryAgentsService(svc), query); notify(ctx, agents.length ? agents.map((a: any) => `${a.id} ${a.status}${a.description ? ` — ${a.description}` : ""}`).join("\n") : "No matching typed PAM agents.", "info"); return; }
    if (sub === "prompts") { const query = nonFlags(rest).join(" ") || undefined; const prompts = filterRegistryRows(await listTypedRegistryPromptsService(svc), query); notify(ctx, prompts.length ? prompts.map((p: any) => `${p.id}${p.description ? ` — ${p.description}` : ""}`).join("\n") : "No matching typed PAM prompts.", "info"); return; }
    if (sub === "policies") { const query = nonFlags(rest).join(" ") || undefined; const policies = filterRegistryRows(await listTypedRegistryPoliciesService(svc), query); notify(ctx, policies.length ? policies.map((p: any) => `${p.id}${p.description ? ` — ${p.description}` : ""}`).join("\n") : "No matching typed PAM policies.", "info"); return; }
    if (sub === "programs") { const query = nonFlags(rest).join(" ") || undefined; const programs = filterRegistryRows(await listProgramsService(svc), query); notify(ctx, programs.length ? programs.map((p: any) => `${p.id} ${p.status} ${p.kind}${p.description ? ` — ${p.description}` : ""}`).join("\n") : "No matching PAM programs.", "info"); return; }
    if (sub === "show") { const kind = rest[0]; const id = rest[1] ?? value(rest, "id"); if (!kind || !id) { notify(ctx, "Usage: /pam registry show agent|program|prompt|policy <id>", "error"); return; } const result = kind === "agent" ? await showTypedRegistryAgentService(svc, id) : kind === "program" ? await showProgramService(svc, id) : kind === "prompt" ? await showTypedRegistryPromptService(svc, id) : kind === "policy" ? await showTypedRegistryPolicyService(svc, id) : undefined; notify(ctx, result ? JSON.stringify(result, null, 2) : "Usage: /pam registry show agent|program|prompt|policy <id>", result ? "info" : "error"); return; }
    if (sub === "approve") { const revisionId = rest[0] ?? value(rest, "revision"); if (!revisionId) { notify(ctx, "Usage: /pam registry approve <revision-id>", "error"); return; } if (!(await confirmIfAvailable(ctx, "Approve PAM agent revision", `Approve and activate ${revisionId}?`))) { notify(ctx, `Approval cancelled: ${revisionId}`, "info"); return; } const revision = await approveTypedAgentRevisionService(svc, revisionId); notify(ctx, `Agent revision active: ${revision.revisionId} agent=${revision.agentId}`, "success"); await refreshCompletionCache(); return; }
    notify(ctx, "Usage: /pam registry reload|agents|programs|prompts|policies|show|approve ...", "info");
  }
  async function handleFeedbackList(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args); const n = Number(value(parts, "n", "10")); const topic = value(parts, "topic");
    const kit = getImprovementKit(pi);
    const limit = Number.isFinite(n) && n > 0 ? n : 10;
    const records = await kit.feedback.list({ domain: "pam", limit: Math.max(limit * 2, 20) });
    const rows = records
      .filter((record: any) => !topic || record.title === topic || record.category === topic || record.kind === topic || record.labels?.includes?.(topic))
      .slice(0, limit);
    const lines = rows.map((record: any) => {
      const label = record.title ? `[${record.title}] ` : record.category ? `[${record.category}] ` : "";
      const text = String(record.body ?? "").split("\n")[0];
      return `${record.id} ${record.kind ?? "record"} ${label}${text}`.trim();
    });
    notify(ctx, lines.join("\n") || "No PAM feedback records found.", "info");
  }
  async function handleFeedback(args: unknown, ctx: any): Promise<void> { const parts = commandParts(args); const sub = parts[0] ?? "help"; const rest = parts.slice(1).join(" "); if (sub === "annotate") return handleAnnotate(rest, ctx, { trailingNoteDefault: true }); if (sub === "note") return handleImprove(`note ${rest}`, ctx); if (sub === "decision") return handleImprove(`decision ${rest}`, ctx); if (sub === "list") return handleFeedbackList(rest, ctx); if (sub === "protocol") return handleProtocol(`discuss ${rest}`, ctx); if (["iteration", "oracle", "parallel"].includes(sub)) return handleProtocol(`${sub} ${rest}`, ctx); if (sub === "find-session" || sub === "find") return handleSessionFind(rest, ctx); if (sub === "think") return handleThink(rest, ctx); notify(ctx, "Usage: /pam fb note|decision|list|annotate|find-session|think|protocol|iteration|oracle|parallel ...", "info"); }
  function backgroundLookupFromArgs(args: unknown): { backgroundId?: string; invocationId?: string; runId?: string } {
    const raw = nonFlags(commandParts(args))[0];
    const ref = raw ? parsePamObjectRef(raw) : undefined;
    if (ref?.type === "run") return { runId: ref.id };
    if (ref?.type === "invocation") return { invocationId: ref.id };
    if (raw?.startsWith("background:")) return { backgroundId: raw.slice("background:".length) };
    if (raw?.startsWith("bg:")) return { backgroundId: raw.slice("bg:".length) };
    return raw ? { backgroundId: raw } : {};
  }
  async function handleLatest(args: unknown, ctx: any): Promise<void> {
    const type = nonFlags(commandParts(args))[0] as string | undefined;
    const s = store();
    const state = await s.load();
    const newest = <T extends { updatedAt?: string; createdAt?: string }>(items: T[]) => items.sort((a, b) => String(b.updatedAt ?? b.createdAt ?? "").localeCompare(String(a.updatedAt ?? a.createdAt ?? "")))[0];
    if (!type || type === "run") { const run = newest(Object.values(state.runs)); if (run) { await openPamObjectInspector(pi, ctx, serviceContextForPi(ctx), { type: "run", id: run.runId }); return; } if (type === "run") { notify(ctx, "No PAM runs found.", "info"); return; } }
    if (type === "invocation") { const inv = newest(Object.values(state.invocations ?? {})); if (!inv) { notify(ctx, "No PAM invocations found.", "info"); return; } await openPamObjectInspector(pi, ctx, serviceContextForPi(ctx), { type: "invocation", id: inv.invocationId }); return; }
    if (type === "manifest") {
      const inv = newest(Object.values(state.invocations ?? {}).filter((i: any) => i.manifestRef));
      if (inv) { await openManifestView(pi, ctx, serviceContextForPi(ctx), inv.invocationId); return; }
      const files = await Promise.all((await readdir(s.invocationManifestsDir).catch(() => [] as string[])).filter(name => name.endsWith(".json")).map(async name => ({ name, mtimeMs: (await stat(join(s.invocationManifestsDir, name)).catch(() => ({ mtimeMs: 0 } as any))).mtimeMs ?? 0 })));
      const latestFile = files.sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name))[0];
      if (!latestFile) { notify(ctx, "No PAM manifests found.", "info"); return; }
      await openManifestView(pi, ctx, serviceContextForPi(ctx), latestFile.name.slice(0, -5)); return;
    }
    notify(ctx, "Usage: /pam latest [run|invocation|manifest]", "error");
  }
  async function handleFailures(_args: unknown, ctx: any): Promise<void> {
    const state = await store().load();
    const rows = [
      ...Object.values(state.runs).filter((r: any) => ["failed", "blocked", "cancelled"].includes(r.status)).map((r: any) => ({ ref: { type: "run" as const, id: r.runId }, at: r.updatedAt, line: `run:${r.runId} ${r.status}` })),
      ...Object.values(state.tasks).filter((t: any) => ["failed", "blocked", "cancelled"].includes(t.status) || t.structuredOutput?.status === "output_invalid").map((t: any) => ({ ref: { type: "task" as const, id: t.taskId }, at: t.updatedAt, line: `task:${t.taskId} ${t.status}${t.structuredOutput?.status === "output_invalid" ? " output_invalid" : ""}` })),
      ...Object.values(state.invocations ?? {}).filter((i: any) => ["failed", "blocked", "cancelled"].includes(i.status) || i.structuredOutput?.status === "output_invalid").map((i: any) => ({ ref: { type: "invocation" as const, id: i.invocationId }, at: i.updatedAt, line: `invocation:${i.invocationId} ${i.status}${i.structuredOutput?.status === "output_invalid" ? " output_invalid" : ""}` }))
    ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 30);
    if (!rows.length) { notify(ctx, "No recent PAM failures found.", "info"); return; }
    if (ctx?.hasUI && typeof ctx.ui?.select === "function") { const labels = rows.map(row => row.line); const selected = await ctx.ui.select("PAM Failures", labels); const row = rows[labels.indexOf(selected)]; if (row) await openPamObjectInspector(pi, ctx, serviceContextForPi(ctx), row.ref as any); return; }
    notify(ctx, rows.map(row => row.line).join("\n"), "info");
  }
  async function handleInbox(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args); const sub = parts[0]; const messageId = parts[1] ?? value(parts, "message"); const svc = serviceContext(store());
    if (sub === "read") { if (!messageId) { notify(ctx, "Usage: /pam inbox read <message-id>", "error"); return; } const msg = await readMessageService(svc, messageId); notify(ctx, [`${msg.messageId} ${msg.subject ?? "(no subject)"}`, msg.body ?? ""].join("\n"), "info"); await refreshCompletionCache(); return; }
    if (sub === "ack") { if (!messageId) { notify(ctx, "Usage: /pam inbox ack <message-id>", "error"); return; } const msg = await ackMessageService(svc, messageId); notify(ctx, `Message acknowledged: ${msg.messageId}`, "success"); await refreshCompletionCache(); return; }
    const state = await store().load(); const messages = Object.values(state.agentMessages ?? {}).filter((m: any) => m.status !== "acked").sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 30);
    notify(ctx, messages.length ? messages.map((m: any) => `${m.messageId} ${m.status} to=${m.toAgentId}${m.fromAgentId ? ` from=${m.fromAgentId}` : ""}${m.subject ? ` — ${m.subject}` : ""}`).join("\n") : "PAM inbox is empty.", "info");
  }
  async function handleInterrupt(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args); const lookup = backgroundLookupFromArgs(args); if (!lookup.backgroundId && !lookup.invocationId && !lookup.runId) { notify(ctx, "Usage: /pam interrupt <run|invocation|background> [--mode soft|hard] [--reason text]", "error"); return; }
    const mode = (value(parts, "mode") as any) ?? "soft"; if (mode === "hard" && !(await confirmIfAvailable(ctx, "Hard interrupt PAM work", "Hard interrupt/cancel active background work?"))) { notify(ctx, "Interrupt cancelled.", "info"); return; }
    const result = await interruptAgentService(serviceContext(store()), { ...lookup, mode, reason: value(parts, "reason") } as any); notify(ctx, result.summary, result.status === "failed" ? "error" : result.status === "not_running" ? "info" : "warning");
  }
  async function handleResume(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args); const positional = nonFlags(parts); const refText = positional[0]; const ref = refText ? parsePamObjectRef(refText) : undefined; const message = positional.slice(1).join(" ");
    if (ref && ["invocation", "agentSessionBinding", "programRun"].includes(ref.type)) {
      if (!message) { notify(ctx, "Usage: /pam resume <invocation|agentSessionBinding|programRun ref> <message...> [--timeout-ms n]", "error"); return; }
      const result = await resumePamRefService(serviceContext(store()), ref, message, { timeoutMs: Number(value(parts, "timeout-ms", "0")) || undefined });
      notify(ctx, result.finalResponse || result.summary || `Resumed ${result.resumedFromRef}`, result.status === "failed" ? "error" : "success"); await refreshCompletionCache(); return;
    }
    const lookup = backgroundLookupFromArgs(args); if ((!lookup.backgroundId && !lookup.invocationId && !lookup.runId) || !message) { notify(ctx, "Usage: /pam resume <invocation|agentSessionBinding|programRun|run|background> <message...> [--timeout-ms n]", "error"); return; }
    const result = await resumeAgentService(serviceContext(store()), { ...lookup, message, mode: "followUp", timeoutMs: Number(value(parts, "timeout-ms", "0")) || undefined } as any); notify(ctx, result.finalResponse || result.summary || `Resumed ${result.resumedFromInvocationId}`, result.status === "failed" ? "error" : "success"); await refreshCompletionCache();
  }
  async function handleUi(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args);
    if (parts[0] === "activity") {
      const next = parts[1] as PamActivityFilter | undefined;
      if (!next) { notify(ctx, `PAM activity filter: ${getPamActivityFilter()}\nAvailable: ${listPamActivityFilters().join(", ")}`, "info"); return; }
      try { setPamActivityFilter(next); notify(ctx, `PAM activity filter set to ${getPamActivityFilter()}. Existing rows may rerender on the next Pi refresh/expand toggle.`, "success"); }
      catch { notify(ctx, `Unknown PAM activity filter: ${next}. Available: ${listPamActivityFilters().join(", ")}`, "error"); }
      return;
    }
    if (parts[0] === "cycle") {
      const next = cyclePamToolDisplayMode();
      notify(ctx, `PAM tool display mode cycled to ${next}. Existing rows may rerender on the next Pi refresh/expand toggle.`, "success");
      return;
    }
    if (parts[0] !== "mode") { notify(ctx, `Usage: /pam ui mode <${listPamToolDisplayModes().join("|")}> | /pam ui cycle | /pam ui activity <${listPamActivityFilters().join("|")}>\nCurrent mode: ${getPamToolDisplayMode()}\nCurrent activity filter: ${getPamActivityFilter()}`, "info"); return; }
    const next = parts[1] as PamToolDisplayMode | undefined;
    if (!next) { notify(ctx, `PAM tool display mode: ${getPamToolDisplayMode()}\nAvailable: ${listPamToolDisplayModes().join(", ")}`, "info"); return; }
    try { setPamToolDisplayMode(next); notify(ctx, `PAM tool display mode set to ${getPamToolDisplayMode()}. Existing rows may rerender on the next Pi refresh/expand toggle.`, "success"); }
    catch { notify(ctx, `Unknown PAM tool display mode: ${next}. Available: ${listPamToolDisplayModes().join(", ")}`, "error"); }
  }
  async function handleDoctor(_args: unknown, ctx: any): Promise<void> {
    const s = store(); const lines: string[] = [];
    lines.push(`store: ${s.dir}`);
    
    // Add backend info
    const backendKind = s.getBackendKind();
    const backendHealth = await s.getHealth();
    lines.push(`backend: kind=${backendKind}`);
    if (backendHealth.error) {
      lines.push(`  health: error ${backendHealth.error}`);
    } else {
      lines.push(`  health: ok`);
      if (backendHealth.schemaVersion) lines.push(`  schemaVersion: ${backendHealth.schemaVersion}`);
      if (backendHealth.walEnabled !== undefined) lines.push(`  walEnabled: ${backendHealth.walEnabled}`);
      if (backendHealth.busyTimeoutMs) lines.push(`  busyTimeoutMs: ${backendHealth.busyTimeoutMs}`);
    }
    
    try { await s.init(); await access(s.dir); lines.push("store access: ok"); } catch (error) { lines.push(`store access: error ${error instanceof Error ? error.message : String(error)}`); }
    try { const state = await s.load(); lines.push(`state: runs=${Object.keys(state.runs).length} agents=${Object.keys(state.agents).length} messages=${Object.keys(state.agentMessages ?? {}).length}`); lines.push(`registry: agents=${Object.keys(state.typedRegistry?.agents ?? {}).length} prompts=${Object.keys(state.typedRegistry?.prompts ?? {}).length} policies=${Object.keys(state.typedRegistry?.policies ?? {}).length}`); } catch (error) { lines.push(`state: error ${error instanceof Error ? error.message : String(error)}`); }
    
    // Add migration status
    try {
      const { checkMigrationStatus } = await import("./core/storage/sqliteMigration");
      const status = await checkMigrationStatus({ root: s.root, cwd: s.cwd });
      lines.push(``);
      if (status.json?.exists) lines.push(`migration source (JSON): agents=${status.json.counts?.agents ?? "?"} runs=${status.json.counts?.runs ?? "?"}`);
      if (status.sqlite?.exists) lines.push(`migration target (SQLite): agents=${status.sqlite.counts?.agents ?? "?"} runs=${status.sqlite.counts?.runs ?? "?"}`);
      if (status.verification && !status.verification.ok) {
        lines.push(`migration status: MISMATCH (${status.verification.mismatches.map(m => `${m.key}:${m.json}→${m.sqlite}`).join(", ")})`);
      } else if (status.json?.exists && status.sqlite?.exists) {
        lines.push(`migration status: VERIFIED`);
      } else if (status.json?.exists && !status.sqlite?.exists) {
        lines.push(`migration status: AVAILABLE (run /pam sqlite migrate --backup <dir>)`);
      }
    } catch (error) {
      // Migration check failed, don't block doctor output
    }
    
    const cache = getPamCompletionCache(); lines.push(`completion cache: ${cache.updatedAt ?? "not refreshed"} refs=${cache.refs.length} agents=${cache.agents.length}`);
    lines.push(`daemon: endpoint=${process.env.PAM_DAEMON_ENDPOINT ?? "auto"} disabled=${process.env.PAM_DAEMON_DISABLED ?? "false"}`);
    lines.push(`session log: ${getSessionPath(ctx) ?? "unavailable"}`);
    notify(ctx, `PAM doctor\n${lines.join("\n")}`, lines.some(line => line.includes("error")) ? "warning" : "info");
  }
  async function handleHelp(args: unknown, ctx: any): Promise<void> { const topic = nonFlags(commandParts(args)).join(" "); const aliases: Record<string, string> = { feedback: "fb", reg: "registry", refs: "refs", "explain-policy": "policy explain" }; const normalized = topic ? aliases[topic] ?? topic : undefined; if (normalized === "refs") { notify(ctx, "Refs use type:id, for example run:abc, invocation:abc, manifest:abc, agent:repo-summarizer, program:std.ralph.loop, revision:rev_123, programRun:pr_123. Short aliases include r:, i:, m:, a:, prog:, rev:, p:, art:, attn:, pr:, nr:, cp:, obs:.", "info"); return; } const command = normalized ? pamCommandByName(normalized) : undefined; if (command) { notify(ctx, formatPamCommandHelp(command), "info"); return; } notify(ctx, `${pamUsage()}\n\nCommands:\n${PAM_TOP_LEVEL_COMMANDS.map(command => `  /pam ${command.name} — ${command.description}`).join("\n")}\n\nTry /pam help fb, /pam help fb note, /pam help registry reload, /pam help run show, /pam help jobs, /pam help refs, /pam help inbox, or /pam help doctor.`, "info"); }
  async function handleSqlite(args: unknown, ctx: any): Promise<void> {
    const parts = commandParts(args);
    const cmd = parts[0];
    try {
      const { checkMigrationStatus, migrateJsonStoreToSqlite, exportSqliteToJson } = await import("./core/storage/sqliteMigration");
      const s = store();
      
      if (!cmd || cmd === "status") {
        const status = await checkMigrationStatus({ root: s.root, cwd: s.cwd });
        const lines = [
          "SQLite Migration Status",
          "",
          `Backend: ${s.getBackendKind()}`,
          ""
        ];
        if (status.json?.exists) lines.push(`JSON source: agents=${status.json.counts?.agents ?? "?"} runs=${status.json.counts?.runs ?? "?"}`);
        if (status.sqlite?.exists) lines.push(`SQLite target: agents=${status.sqlite.counts?.agents ?? "?"} runs=${status.sqlite.counts?.runs ?? "?"}`);
        if (status.verification) {
          lines.push(`Verification: ${status.verification.ok ? "MATCHED" : "MISMATCH"}`);
          if (!status.verification.ok) {
            status.verification.mismatches.forEach(m => lines.push(`  ${m.key}: json=${m.json} sqlite=${m.sqlite}`));
          }
        }
        notify(ctx, lines.join("\n"), status.ok ? "info" : "warning");
      } else if (cmd === "migrate") {
        const backupFlag = parts.indexOf("--backup");
        const backupDir = backupFlag > 0 ? parts[backupFlag + 1] : undefined;
        const dryRun = parts.includes("--dry-run");
        
        if (!backupDir && !dryRun) {
          notify(ctx, "Usage: /pam sqlite migrate --backup <dir> [--dry-run]", "error");
          return;
        }
        
        const report = await migrateJsonStoreToSqlite({
          root: s.root,
          cwd: s.cwd,
          backupDir,
          dryRun,
          verify: true
        });
        
        const msg = dryRun ? "[DRY RUN] " : "";
        notify(ctx, `${msg}Migration ${report.ok ? "succeeded" : "failed"}\n${JSON.stringify(report.counts)}\nReport: ${report.reportPath ?? "(none)"}`, report.ok ? "info" : "warning");
      } else if (cmd === "export") {
        const outDir = parts[1] ?? "/tmp/pam-export";
        const result = await exportSqliteToJson({
          root: s.root,
          cwd: s.cwd,
          outDir
        });
        notify(ctx, `Exported to ${outDir}\nstate.json: ${result.statePath}\nevents.jsonl: ${result.eventsPath}\nmanifest: ${outDir}/export-manifest.json`, "info");
      } else if (cmd === "verify") {
        const status = await checkMigrationStatus({ root: s.root, cwd: s.cwd });
        if (!status.verification) {
          notify(ctx, "No JSON/SQLite pair to verify", "info");
          return;
        }
        notify(ctx, `Verification: ${status.verification.ok ? "OK" : "MISMATCH"}${status.verification.mismatches.length ? "\n" + status.verification.mismatches.map(m => `${m.key}: json=${m.json} sqlite=${m.sqlite}`).join("\n") : ""}`, status.verification.ok ? "info" : "warning");
      } else {
        notify(ctx, "Usage: /pam sqlite [status|migrate|verify|export]\n  status - Show migration status\n  migrate --backup <dir> - Migrate JSON to SQLite with backup\n  verify - Verify JSON/SQLite consistency\n  export <dir> - Export SQLite back to JSON", "info");
      }
    } catch (error) {
      notify(ctx, `SQLite command error: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }
  const dispatchPam = async (group: string | undefined, rest: string, ctx: any, restParts?: string[]) => {
    if (!group || group === "home") return handlePamPalette(rest, ctx);
    if (group === "help") return handleHelp(rest, ctx);
    if (group === "attention") return handleAttention(rest, ctx);
    if (group === "monitor") return handleMonitor(rest, ctx);
    if (group === "diff") return handleDiff(rest, ctx);
    if (group === "inspect" || group === "open") return handleInspect(rest, ctx);
    if (group === "search") return handleSearch(rest, ctx);
    if (group === "browse" || group === "list") return handleBrowse(rest, ctx);
    if (group === "manifest") return handleManifest(rest, ctx);
    if (group === "replay") return handleReplay(rest, ctx);
    if (group === "topology") return handleTopology(rest, ctx);
    if (group === "timeline") return handleTimeline(rest, ctx);
    if (group === "lineage") return handleLineage(rest, ctx);
    if (group === "explain-policy") return handleExplainPolicy(rest, ctx);
    if (group === "policy") { const p = commandParts(rest); if (p[0] === "explain") return handleExplainPolicy(p.slice(1).join(" "), ctx); return handleRegistry(`policies ${p[0] === "list" ? p.slice(1).join(" ") : rest}`, ctx); }
    if (group === "status") { const p = commandParts(rest); const id = nonFlags(p)[0]; return id ? handleCompactJobs(`show ${rest}`, ctx) : handleStatus(rest, ctx); }
    if (group === "queue") return handleQueue(rest, ctx);
    if (group === "run") { const p = commandParts(rest); if (p[0] === "show") return p[1] ? handleRun(`--run ${p[1]}`, ctx) : handleRun("--run", ctx); if (p[0] === "live") return handleAudit(`live --run ${p[1] ?? ""}`, ctx); return p.length > 0 ? handleCompactRun(rest, ctx) : handleRun(rest, ctx); }
    if (group === "flow") return handleCompactFlow(rest, ctx);
    if (group === "scratchpad" || group === "sp") return handleCompactScratchpad(restParts ?? rest, ctx);
    if (group === "jobs") return handleCompactJobs(rest, ctx);
    if (group === "work") return handleWork(rest, ctx);
    if (group === "await") return handleCompactJobs(`await ${rest}`, ctx);
    if (group === "stop") return handleCompactJobs(`cancel ${rest}`, ctx);
    if (group === "route") { const result = await pamRegistryFacadeService(serviceContext(store()), { action: "route" }); notify(ctx, result.content[0].text, "info"); return; }
    if (group === "reload") { const result = await pamRegistryFacadeService(serviceContext(store()), { action: "reload" }); notify(ctx, result.content[0].text, "info"); return; }
    if (group === "program") { const p = commandParts(rest); if (p[0] === "run") return handleRun(`program ${p.slice(1).join(" ")}`, ctx); if (!p[0] || p[0] === "list") return handleRegistry(`programs ${p.slice(1).join(" ")}`, ctx); return handleRegistry(`show program ${rest}`, ctx); }
    if (group === "action") return openPamActionRunnerModal(pi, ctx, serviceContextForPi(ctx));
    if (group === "dispatch") return handleDispatch(rest, ctx);
    if (group === "artifact") return handleArtifact(rest, ctx);
    if (group === "schema") return handleSchema(rest, ctx);
    if (group === "dashboard") return handleDashboard(rest, ctx);
    if (group === "loop") return handleLoop(rest, ctx);
    if (group === "manual") return handleManual(rest, ctx);
    if (group === "audit") return handleAudit(rest, ctx);
    if (group === "registry" || group === "reg") return handleRegistry(rest, ctx);
    if (group === "fb" || group === "feedback") return handleFeedback(rest, ctx);
    if (group === "latest") return handleLatest(rest, ctx);
    if (group === "failures") return handleFailures(rest, ctx);
    if (group === "inbox") return handleInbox(rest, ctx);
    if (group === "interrupt") return handleInterrupt(rest, ctx);
    if (group === "resume") return handleResume(rest, ctx);
    if (group === "ui") return handleUi(rest, ctx);
    if (group === "doctor") return handleCompactDoctor(rest, ctx);
    if (group === "sqlite") return handleSqlite(rest, ctx);
    if (group === "agents") return handleRegistry(`agents ${rest}`, ctx);
    if (group === "agent") return handleRegistry(`show agent ${rest}`, ctx);
    if (group === "policies") return handleRegistry(`policies ${rest}`, ctx);
    if (group === "prompts") return handleRegistry(`prompts ${rest}`, ctx);
    if (group === "approve") return handleRegistry(`approve ${rest}`, ctx);
    notify(ctx, pamUsage(), "info");
  };
  pi.registerCommand("pam", { description: pamCommandDescription("pam", "Open PAM or run PAM subcommands for agents, runs, registry, audit, and feedback."), getArgumentCompletions: getPamArgumentCompletions, handler: async (args, ctx) => withPamToolServiceContext(ctx, async () => { try { const parts = commandParts(args); await dispatchPam(parts[0], parts.slice(1).join(" "), ctx, parts.slice(1)); } catch (error) { notify(ctx, `PAM command failed: ${error instanceof Error ? error.message : String(error)}`, "error"); } }) });
  pi.registerCommand("pam:status", { description: pamCommandDescription("pam:status", "Show PAM health, queue counts, running work, and attention summary."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleStatus(args, ctx)) });
  pi.registerCommand("pam:queue", { description: pamCommandDescription("pam:queue", "List queued PAM tasks."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleQueue(args, ctx)) });
  pi.registerCommand("pam:run", { description: pamCommandDescription("pam:run", "Start a guided typed-agent or program run, or open a run with --run <id>."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleRun(args, ctx)) });
  pi.registerCommand("pam:work", { description: pamCommandDescription("pam:work", "Use role-neutral PAM work modes for routing, foreground/background runs, flows, monitoring, jobs, and status."), getArgumentCompletions: getPamArgumentCompletions, handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleWork(args, ctx)) });
  pi.registerCommand("pam:action", { description: pamCommandDescription("pam:action", "Open the PAM action runner."), handler: (_args, ctx) => withPamToolServiceContext(ctx, () => openPamActionRunnerModal(pi, ctx, serviceContextForPi(ctx))) });
  pi.registerCommand("pam:dispatch", { description: pamCommandDescription("pam:dispatch", "Dispatch one queued PAM task through the SDK backend."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleDispatch(args, ctx)) });
  pi.registerCommand("pam:artifact", { description: pamCommandDescription("pam:artifact", "Link an artifact or read a safe bounded excerpt."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleArtifact(args, ctx)) });
  pi.registerCommand("pam:schema", { description: pamCommandDescription("pam:schema", "Validate a PAM schema, artifact, or orchestration definition."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleSchema(args, ctx)) });
  pi.registerCommand("pam:dashboard", { description: pamCommandDescription("pam:dashboard", "Open the PAM dashboard modal."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleDashboard(args, ctx)) });
  pi.registerCommand("pam:loop", { description: pamCommandDescription("pam:loop", "Find and watch active/recent PAM loops."), getArgumentCompletions: getPamArgumentCompletions, handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleLoop(args, ctx)) });
  pi.registerCommand("pam:manual", { description: pamCommandDescription("pam:manual", "Open the PAM user manual."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleManual(args, ctx)) });
  pi.registerCommand("pam:scratchpad", { description: pamCommandDescription("pam:scratchpad", "Show a scratchpad ProgramRun result."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleCompactScratchpad(args, ctx)) });
  pi.registerCommand("pam:audit", { description: pamCommandDescription("pam:audit", "Generate session/run audit artifacts, gate checks, or operations reports."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleAudit(args, ctx)) });
  pi.registerCommand("pam:open", { description: pamCommandDescription("pam:open", "Open the inspector for any PAM object ref."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleInspect(args, ctx)) });
  pi.registerCommand("pam:help", { description: pamCommandDescription("pam:help", "Show PAM command help, examples, aliases, refs, and flags."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleHelp(args, ctx)) });
  pi.registerCommand("pam:search", { description: pamCommandDescription("pam:search", "Search PAM runs, agents, manifests, policies, and artifacts."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleSearch(args, ctx)) });
  pi.registerCommand("pam:list", { description: pamCommandDescription("pam:list", "Browse PAM objects by type."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleBrowse(args, ctx)) });
  pi.registerCommand("pam:attention", { description: pamCommandDescription("pam:attention", "Review PAM items needing operator attention."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleAttention(args, ctx)) });
  pi.registerCommand("pam:topology", { description: pamCommandDescription("pam:topology", "View graph relationships around a PAM object."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleTopology(args, ctx)) });
  pi.registerCommand("pam:timeline", { description: pamCommandDescription("pam:timeline", "View chronological events for a PAM object."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleTimeline(args, ctx)) });
  pi.registerCommand("pam:lineage", { description: pamCommandDescription("pam:lineage", "View provenance and parent/child links for a PAM object."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleLineage(args, ctx)) });
  pi.registerCommand("pam:diff", { description: pamCommandDescription("pam:diff", "Compare two manifests or two agent revisions."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleDiff(args, ctx)) });
  pi.registerCommand("pam:policy:explain", { description: pamCommandDescription("pam:policy:explain", "Explain policy decisions for a PAM object."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleExplainPolicy(args, ctx)) });
  pi.registerCommand("pam:monitor", { description: pamCommandDescription("pam:monitor", "Open the latest or selected active run."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleMonitor(args, ctx)) });
  pi.registerCommand("pam:manifest", { description: pamCommandDescription("pam:manifest", "Open an invocation execution manifest."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleManifest(args, ctx)) });
  pi.registerCommand("pam:replay", { description: pamCommandDescription("pam:replay", "Replay a replayable invocation manifest."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleReplay(args, ctx)) });
  pi.registerCommand("pam:artifact:excerpt", { description: pamCommandDescription("pam:artifact:excerpt", "Read a safe bounded artifact excerpt."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleArtifact(`excerpt ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:agents", { description: pamCommandDescription("pam:agents", "List typed PAM agent definitions from the registry."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleRegistry(`agents ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:policies", { description: pamCommandDescription("pam:policies", "List PAM policy definitions from the registry."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleRegistry(`policies ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:prompts", { description: pamCommandDescription("pam:prompts", "List typed PAM prompt definitions from the registry."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleRegistry(`prompts ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:approve", { description: pamCommandDescription("pam:approve", "Approve and activate an agent draft revision."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleRegistry(`approve ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:reg:reload", { description: pamCommandDescription("pam:reg:reload", "Reload trusted local PAM agents, prompts, policies, and programs."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleRegistry(`reload ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:fb:annotate", { description: pamCommandDescription("pam:fb:annotate", "Attach an operator annotation to PAM objects or this session."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleAnnotate(args, ctx, { trailingNoteDefault: true })) });
  pi.registerCommand("pam:fb:note", { description: pamCommandDescription("pam:fb:note", "Record a PAM feedback note."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleImprove(`note ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:fb:decision", { description: pamCommandDescription("pam:fb:decision", "Record a durable PAM design or process decision."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleImprove(`decision ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:fb:list", { description: pamCommandDescription("pam:fb:list", "List recent PAM feedback, annotations, and protocol records."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleFeedbackList(args, ctx)) });
  pi.registerCommand("pam:fb:protocol", { description: pamCommandDescription("pam:fb:protocol", "Record a PAM protocol or coordination note."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleProtocol(`discuss ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:fb:iteration", { description: pamCommandDescription("pam:fb:iteration", "Record an iteration-loop protocol signal."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleProtocol(`iteration ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:fb:oracle", { description: pamCommandDescription("pam:fb:oracle", "Record a question that should route to a human or oracle decision."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleProtocol(`oracle ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:fb:parallel", { description: pamCommandDescription("pam:fb:parallel", "Record a parallelization opportunity or plan."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleProtocol(`parallel ${String(args ?? "")}`, ctx)) });
  pi.registerCommand("pam:fb:find", { description: pamCommandDescription("pam:fb:find", "Search prior Pi sessions for feedback evidence."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleSessionFind(args, ctx)) });
  pi.registerCommand("pam:fb:think", { description: pamCommandDescription("pam:fb:think", "Turn freeform feedback into PAM records and evidence searches."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleThink(args, ctx)) });
  pi.registerCommand("pam:latest", { description: pamCommandDescription("pam:latest", "Open the latest run, invocation, manifest, or object."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleLatest(args, ctx)) });
  pi.registerCommand("pam:failures", { description: pamCommandDescription("pam:failures", "List recent failed, blocked, cancelled, or output-invalid PAM objects."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleFailures(args, ctx)) });
  pi.registerCommand("pam:inbox", { description: pamCommandDescription("pam:inbox", "List, read, or acknowledge PAM agent messages."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleInbox(args, ctx)) });
  pi.registerCommand("pam:interrupt", { description: pamCommandDescription("pam:interrupt", "Soft or hard interrupt active PAM background work."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleInterrupt(args, ctx)) });
  pi.registerCommand("pam:resume", { description: pamCommandDescription("pam:resume", "Resume, steer, or follow up to a stored PAM agent session."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleResume(args, ctx)) });
  pi.registerCommand("pam:doctor", { description: pamCommandDescription("pam:doctor", "Run compact PAM doctor diagnostics for registry, agents, workflows, storage, runtime, and UI readiness."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleCompactDoctor(args, ctx)) });
  pi.registerCommand("pam:sqlite", { description: pamCommandDescription("pam:sqlite", "SQLite migration: status, migrate --backup <dir>, verify, or export <dir>."), handler: (args, ctx) => withPamToolServiceContext(ctx, () => handleSqlite(args, ctx)) });
}
