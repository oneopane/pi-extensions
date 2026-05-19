import { describe, expect, test } from "bun:test";
import { SimpleMenu } from "../src/ui/components";
import { cyclePamToolDisplayMode, getPamActivityFilter, getPamToolDisplayMode, listPamToolDisplayModes, pamStatusMessageRenderer, pamToolCallRenderer, pamToolRenderers, projectionMessageRenderer, setPamActivityFilter, setPamToolDisplayMode } from "../src/ui/renderers";

const theme = { fg: (_name: string, text: string) => text, bold: (text: string) => text };

describe("PAM renderers", () => {
  test("status and projection message renderers return component-shaped output", () => {
    const status = pamStatusMessageRenderer({ content: "q=0 run=1", details: { counts: { runs: 1, queued: 0 }, attention: { open: 2, acknowledged: 1 } } }, { expanded: true }, theme);
    expect(status.render(120).join("\n")).toContain("[PAM]");
    expect(status.render(120).join("\n")).toContain("attention=2/1");

    const projection = projectionMessageRenderer({ content: "run:run-1", details: { projection: { ref: { type: "run", id: "run-1" }, title: "Run run-1", provenance: [], relations: [], timeline: [], actions: [] } } }, { expanded: true }, theme);
    expect(projection.render(120).join("\n")).toContain("[PAM object]");
    expect(projection.render(120).join("\n")).toContain("run:run-1");

    const durable = projectionMessageRenderer({ content: "programRun:loop", details: { projection: { ref: { type: "programRun", id: "loop" }, title: "ProgramRun loop", status: "running", summary: "2 node(s)", provenance: [], relations: [], timeline: [], actions: [], sections: [{ title: "Loop status", kind: "json", content: { status: "running", iterations: 2 } }, { title: "RLM frontier", kind: "table", content: [{ itemId: "root" }] }] } } }, { expanded: false }, theme).render(160).join("\n");
    expect(durable).toContain("[PAM object · durable]");
    expect(durable).toContain("Highlights:");
    expect(durable).toContain("Loop status");
    expect(durable).toContain("RLM frontier: 1 item(s)");
  });

  test("tool renderers provide compact collapsed and curated expanded views", () => {
    const renderers = pamToolRenderers({ name: "pam_status", label: "PAM Status" });
    const call = renderers.renderCall({ includeEvents: true }, theme).render(120).join("\n");
    expect(call).toContain("[status] PAM Status");
    expect(call).toContain("includeEvents=true");

    const expandedCall = renderers.renderCall({ includeEvents: true, task: "x".repeat(2000) }, theme, { expanded: true, toolCallId: "call-1", executionStarted: true, argsComplete: true }).render(200).join("\n");
    expect(expandedCall).toContain("Status: completed · args complete");
    expect(expandedCall).toContain("Arguments:");
    expect(expandedCall.length).toBeLessThan(2500);

    const noisyActivities: any[] = Array.from({ length: 200 }, (_, i) => ({ type: "message_update", messageType: i % 2 ? "text_delta" : "thinking_delta" }));
    noisyActivities.push({ type: "tool_execution_start", toolName: "read" });
    const result = { content: [{ type: "text", text: Array.from({ length: 100 }, (_, i) => `line ${i}`).join("\n") }], details: { status: { agents: 2, runs: 3, queued: 0, running: 1 }, recentEvents: [{ id: "evt-1" }], activities: noisyActivities, runId: "run-1", invocationId: "inv-1" } };
    const collapsed = renderers.renderResult(result, { expanded: false }, theme).render(120).join("\n");
    expect(collapsed).toContain("runs=3");
    expect(collapsed).not.toContain("Details:");

    const expanded = renderers.renderResult(result, { expanded: true }, theme).render(200).join("\n");
    expect(expanded).toContain("Health counts:");
    expect(expanded).toContain("agents: 2");
    expect(expanded).toContain("Queue/runs:");
    expect(expanded).toContain("Recent significant events:");
    expect(expanded).not.toContain("Details:");
    expect(expanded.length).toBeLessThan(5000);
  });

  test("tool result renderer extracts nested manifest IDs and structured-output failure kinds", () => {
    const renderers = pamToolRenderers({ name: "pam_run_agent", label: "PAM Run" });
    const result = { details: { result: { runId: "run-1", taskId: "task-1", invocationId: "inv-1", programRunId: "pr-1", nodeRunId: "nr-1", workspaceId: "workspace-1", manifestRef: { path: "/tmp/manifests/inv-1.json", sha256: "sha" }, structuredOutput: { status: "output_invalid", failureKind: "tool_payload_schema_invalid" } } } };
    const collapsed = renderers.renderResult(result, { expanded: false }, theme).render(240).join("\n");
    expect(collapsed).toContain("✗ PAM [agent] failed");
    expect(collapsed).toContain("run=run-1");
    expect(collapsed).toContain("invocation=inv-1");

    const expanded = renderers.renderResult(result, { expanded: true }, theme).render(240).join("\n");
    expect(expanded).toContain("task: task-1");
    expect(expanded).toContain("manifest:inv-1");
    expect(expanded).toContain("manifest path: /tmp/manifests/inv-1.json");
    expect(expanded).toContain("/pam manifest manifest:inv-1");
    expect(expanded).toContain("programRun: pr-1");
    expect(expanded).toContain("nodeRun: nr-1");

    const nestedBackground = renderers.renderResult({ details: { result: { backgroundId: "bg-1", messageId: "msg-1", artifactId: "art-1" } } }, { expanded: true }, theme).render(240).join("\n");
    expect(nestedBackground).toContain("background: bg-1");
    expect(nestedBackground).toContain("message: msg-1");
    expect(nestedBackground).toContain("artifact: art-1");
    expect(nestedBackground).toContain("pam_agent_status backgroundId=bg-1");
    expect(nestedBackground).toContain("pam_artifact action=excerpt artifactId=art-1");

    const artifactPath = renderers.renderResult({ details: { artifactId: "art-2", path: "/tmp/artifact.txt" } }, { expanded: true }, theme).render(240).join("\n");
    expect(artifactPath).toContain("artifact: art-2");
    expect(artifactPath).toContain("pam_artifact action=excerpt artifactId=art-2");
    expect(artifactPath).not.toContain("manifest: /tmp/artifact.txt");
  });

  test("tool result renderer normalizes status copy and glyphs", () => {
    const renderers = pamToolRenderers({ name: "pam_run_agent", label: "PAM Run" });
    const completed = renderers.renderResult({ details: { status: "succeeded", runId: "run-1" } }, { expanded: false }, theme).render(120).join("\n");
    expect(completed).toContain("✓ PAM [agent] completed");
    expect(completed).not.toContain("PAM complete ·");

    const running = renderers.renderResult({}, { isPartial: true }, theme).render(120).join("\n");
    expect(running).toContain("… PAM [agent] running");

    const failed = renderers.renderResult({ details: { status: "output_invalid" } }, { expanded: false }, theme).render(120).join("\n");
    expect(failed).toContain("✗ PAM [agent] failed");

    const timeout = renderers.renderResult({ details: { status: "timeout" } }, { expanded: false }, theme).render(120).join("\n");
    expect(timeout).toContain("◷ PAM [agent] timeout");
  });

  test("pam_call_agent expanded profile renders response before operational metadata", () => {
    const renderers = pamToolRenderers({ name: "pam_call_agent", label: "PAM Call Agent" });
    const result = { content: [{ type: "text", text: "Child agent final answer." }], details: { status: "succeeded", agent: "scout", target: "new", runId: "run-1", invocationId: "inv-1", createdAt: "2026-05-15T00:00:00.000Z", completedAt: "2026-05-15T00:00:18.400Z" } };
    const collapsed = renderers.renderResult(result, { expanded: false }, theme).render(160).join("\n");
    expect(collapsed).toContain("agent=scout");
    expect(collapsed).toContain("target=new");
    expect(collapsed).toContain("run=run-1");
    expect(collapsed).toContain("duration=18s");

    const expanded = renderers.renderResult(result, { expanded: true }, theme).render(160).join("\n");
    expect(expanded.indexOf("Response:")).toBeGreaterThanOrEqual(0);
    expect(expanded.indexOf("Response:")).toBeLessThan(expanded.indexOf("Outcome:"));
    expect(expanded).toContain("Child agent final answer.");
    expect(expanded).not.toContain("Output:");
    expect(expanded).toContain("duration: 18s");
    expect(expanded).toContain("pam_run_show runId=run-1");
    expect(expanded).toContain("pam_agent_status invocationId=inv-1");
  });

  test("pam_call_agent partial profile surfaces live refs and latest progress", () => {
    const renderers = pamToolRenderers({ name: "pam_call_agent", label: "PAM Call Agent" });
    const partial = renderers.renderResult({ details: { status: "running", agent: "scout", runId: "run-1", invocationId: "inv-1", progress: { latestEvent: "tool_execution_start · tool=read" }, activities: [{ type: "tool_execution_start", toolName: "read" }] } }, { isPartial: true }, theme).render(200).join("\n");
    expect(partial).toContain("… PAM [agent] running");
    expect(partial).toContain("agent=scout");
    expect(partial).toContain("status=running");
    expect(partial).toContain("run=run-1");
    expect(partial).toContain("invocation=inv-1");
    expect(partial).toContain("progress=tool_execution_start · tool=read");
    expect(partial).not.toContain("tool running…");
  });

  test("background profiles suggest lifecycle control commands", () => {
    const spawnRenderers = pamToolRenderers({ name: "pam_spawn_agent", label: "PAM Spawn Agent" });
    const spawnExpanded = spawnRenderers.renderResult({ details: { status: "running", backgroundId: "bg-1", invocationId: "inv-1", runId: "run-1", taskId: "task-1" } }, { expanded: true }, theme).render(160).join("\n");
    expect(spawnExpanded).toContain("Background invocation:");
    expect(spawnExpanded).toContain("How to continue:");
    expect(spawnExpanded).toContain("pam_agent_status backgroundId=bg-1");
    expect(spawnExpanded).toContain("pam_await_agent backgroundId=bg-1");
    expect(spawnExpanded).toContain("pam_interrupt_agent backgroundId=bg-1 mode=soft");

    const statusRenderers = pamToolRenderers({ name: "pam_agent_status", label: "PAM Agent Status" });
    const statusExpanded = statusRenderers.renderResult({ details: { status: "running", backgroundId: "bg-1", finalResponse: "done" } }, { expanded: true }, theme).render(160).join("\n");
    expect(statusExpanded).toContain("Status:");
    expect(statusExpanded).toContain("Progress:");
    expect(statusExpanded).toContain("final response: available");
    expect(statusExpanded).toContain("Controls:");
  });

  test("pam_record_insight profile explains durable memory impact", () => {
    const renderers = pamToolRenderers({ name: "pam_record_insight", label: "PAM Record Insight" });
    const result = { details: { id: "dec-1", kind: "decision", topic: "tool-ui", severity: "info", text: "Use curated summaries instead of raw JSON dumps." } };
    const collapsed = renderers.renderResult(result, { expanded: false }, theme).render(160).join("\n");
    expect(collapsed).toContain("[gov]");
    expect(collapsed).toContain("kind=decision");
    expect(collapsed).toContain("id=dec-1");
    const expanded = renderers.renderResult(result, { expanded: true }, theme).render(160).join("\n");
    expect(expanded).toContain("Recorded insight:");
    expect(expanded).toContain("kind: decision");
    expect(expanded).toContain("Text:");
    expect(expanded).toContain("Stored for:");
    expect(expanded).toContain("PAM self-improvement");
  });

  test("agent listing profiles render bounded tables and summaries", () => {
    const sessions = pamToolRenderers({ name: "pam_agents", label: "PAM Agent Sessions" });
    const expandedSessions = sessions.renderResult({ details: { agents: [
      { agentId: "scout", status: "idle", session: { sessionPath: "/tmp/scout.jsonl", bindingStatus: "sdk-bound" } },
      { agentId: "worker", status: "running", session: { bindingStatus: "missing" } }
    ] } }, { expanded: true }, theme).render(200).join("\n");
    expect(expandedSessions).toContain("Agent sessions:");
    expect(expandedSessions).toContain("scout");
    expect(expandedSessions).toContain("Summary:");
    expect(expandedSessions).toContain("missing bindings: 1");

    const definitions = pamToolRenderers({ name: "pam_list_agents", label: "PAM List Agent Definitions" });
    const collapsedDefinitions = definitions.renderResult({ details: { agents: [{ id: "repo-summarizer", status: "active", currentRevisionId: "rev-1" }] } }, { expanded: false }, theme).render(200).join("\n");
    expect(collapsedDefinitions).toContain("agents=1");
    const expandedDefinitions = definitions.renderResult({ details: { agents: [{ id: "repo-summarizer", status: "active", currentRevisionId: "rev-1" }] } }, { expanded: true }, theme).render(200).join("\n");
    expect(expandedDefinitions).toContain("Agent definitions:");
    expect(expandedDefinitions).toContain("revision/kind");
    expect(expandedDefinitions).toContain("rev-1");
  });

  test("tool result rendering adapts narrow table rows and styles semantic lines", () => {
    const styledTheme = { fg: (name: string, text: string) => `<${name}>${text}</${name}>`, bold: (text: string) => `**${text}**` };
    const sessions = pamToolRenderers({ name: "pam_agents", label: "PAM Agent Sessions" });
    const component = sessions.renderResult({ details: { agents: [{ agentId: "agent-with-very-long-identifier", status: "idle", session: { sessionPath: "/tmp/a/really/long/session/path/that/should/not/eat/the/identifier.jsonl", bindingStatus: "sdk-bound" } }] } }, { expanded: true }, styledTheme);
    const narrow = component.render(54).join("\n");
    expect(narrow).toContain("agent-with-very-long-identifier");
    expect(narrow).toContain("session");
    const wide = component.render(200).join("\n");
    expect(wide).toContain("<accent>Agent sessions:</accent>");
    const refs = pamToolRenderers({ name: "pam_call_agent", label: "PAM Call Agent" }).renderResult({ details: { status: "succeeded", runId: "run-1" } }, { expanded: true }, styledTheme).render(200).join("\n");
    expect(refs).toContain("<muted>  run: run-1</muted>");
    expect(refs).toContain("<accent>  pam_run_show runId=run-1</accent>");
  });

  test("pam_run_typed profile foregrounds schema and structured output", () => {
    const renderers = pamToolRenderers({ name: "pam_run_typed", label: "PAM Run Typed Agent" });
    const result = { details: { agent: "repo-summarizer", status: "succeeded", runId: "run-1", invocationId: "inv-1", output: { summary: "ok", files: 2 }, structuredOutput: { status: "valid" }, usage: { inputTokens: 1200, outputTokens: 45, cost: "$0.01" }, budget: { callsUsed: 2, callsMax: 20, iterationsUsed: 1, iterationsMax: 5 } } };
    const collapsed = renderers.renderResult(result, { expanded: false }, theme).render(200).join("\n");
    expect(collapsed).toContain("agent=repo-summarizer");
    expect(collapsed).toContain("output valid");
    const expanded = renderers.renderResult(result, { expanded: true }, theme).render(200).join("\n");
    expect(expanded).toContain("Typed run:");
    expect(expanded).toContain("agent: repo-summarizer");
    expect(expanded).toContain("input: schema valid");
    expect(expanded).toContain("output: valid");
    expect(expanded).toContain("structured output: captured");
    expect(expanded).toContain("Output preview:");
    expect(expanded).toContain("Usage:");
    expect(expanded).toContain("inputTokens: 1200");
    expect(expanded).toContain("Budget:");
    expect(expanded).toContain("calls: 2/20");
    expect(expanded).toContain("pam_run_show runId=run-1");
  });

  test("pam_run_parallel profile renders fanout counts and failures first", () => {
    const renderers = pamToolRenderers({ name: "pam_run_parallel", label: "PAM Parallel" });
    const result = { details: { maxConcurrency: 3, results: [
      { agent: "scout-ui", status: "succeeded", invocationId: "inv-1" },
      { agent: "scout-risk", status: "output_invalid", invocationId: "inv-2" }
    ] } };
    const collapsed = renderers.renderResult(result, { expanded: false }, theme).render(200).join("\n");
    expect(collapsed).toContain("tasks=2");
    expect(collapsed).toContain("succeeded=1");
    expect(collapsed).toContain("failed=1");
    const expanded = renderers.renderResult(result, { expanded: true }, theme).render(200).join("\n");
    expect(expanded).toContain("Parallel run:");
    expect(expanded).toContain("max concurrency: 3");
    expect(expanded).toContain("Children:");
    expect(expanded.indexOf("scout-risk")).toBeLessThan(expanded.indexOf("scout-ui"));
    expect(expanded).toContain("Inspect failed:");
    expect(expanded).toContain("pam_agent_status invocationId=inv-2");
  });

  test("renderer caps long previews, tables, and unknown result shapes", () => {
    const unknown = pamToolRenderers({ name: "pam_unknown", label: "PAM Unknown" });
    const expandedUnknown = unknown.renderResult({ content: [{ type: "text", text: Array.from({ length: 80 }, (_, i) => `line ${i}`).join("\n") }], details: { status: "succeeded" } }, { expanded: true }, theme).render(240).join("\n");
    expect(expandedUnknown).toContain("Output:");
    expect(expandedUnknown).toContain("more line(s)");
    expect(expandedUnknown.length).toBeLessThan(3200);

    const manyAgents = pamToolRenderers({ name: "pam_agents", label: "PAM Agent Sessions" });
    const expandedAgents = manyAgents.renderResult({ details: { agents: Array.from({ length: 15 }, (_, i) => ({ agentId: `agent-${i}`, status: "idle", session: { bindingStatus: "missing" } })) } }, { expanded: true }, theme).render(240).join("\n");
    expect(expandedAgents).toContain("… 5 more agent(s)");
    expect(expandedAgents).not.toContain("agent-14");

    const expandedCall = unknown.renderCall({ task: "x".repeat(2000) }, theme, { expanded: true, executionStarted: true, argsComplete: true }).render(240).join("\n");
    expect(expandedCall.length).toBeLessThan(1400);
  });

  test("activity summaries include semantic category counts", () => {
    const renderers = pamToolRenderers({ name: "pam_call_agent", label: "PAM Call Agent" });
    const expanded = renderers.renderResult({ details: { activities: [
      { type: "message_update", messageType: "text_delta" },
      { type: "tool_execution_start", toolName: "read" },
      { eventType: "gate.policy.block", severity: "error" },
      { eventType: "manifest.recorded" },
      { eventType: "task.completed", status: "succeeded" }
    ] } }, { expanded: true }, theme).render(200).join("\n");
    expect(expanded).toContain("stream deltas hidden: 1");
    expect(expanded).toContain("activity filter: all-counted");
    expect(expanded).toContain("tool: 1");
    expect(expanded).toContain("error: 1");
    expect(expanded).toContain("durable: 1");
    expect(expanded).toContain("lifecycle: 1");
    expect(expanded).toContain("category=tool");
  });

  test("activity filter modes narrow expanded activity summaries", () => {
    const previous = getPamActivityFilter();
    try {
      const renderers = pamToolRenderers({ name: "pam_call_agent", label: "PAM Call Agent" });
      const result = { details: { activities: [
        { type: "tool_execution_start", toolName: "read" },
        { type: "tool_execution_end", toolName: "read" },
        { eventType: "policy.blocked", severity: "error" },
        { eventType: "task.completed", status: "succeeded" }
      ] } };
      setPamActivityFilter("errors");
      const errors = renderers.renderResult(result, { expanded: true }, theme).render(200).join("\n");
      expect(errors).toContain("activity filter: errors");
      expect(errors).toContain("error: 1");
      expect(errors).not.toContain("tool: 2");
      setPamActivityFilter("tools");
      const tools = renderers.renderResult(result, { expanded: true }, theme).render(200).join("\n");
      expect(tools).toContain("activity filter: tools");
      expect(tools).toContain("tool: 2");
      expect(tools).not.toContain("lifecycle: 1");
      setPamActivityFilter("none");
      const none = renderers.renderResult(result, { expanded: true }, theme).render(200).join("\n");
      expect(none).toContain("events: 4 total");
      expect(none).not.toContain("significant events:");
    } finally {
      setPamActivityFilter(previous);
    }
  });

  test("PAM adapter keeps public mode commands backed by the shared mode store", () => {
    const previous = getPamToolDisplayMode();
    try {
      expect(listPamToolDisplayModes()).toEqual(["normal", "compact", "expanded", "debug", "audit", "copy-friendly", "answer-only"]);
      setPamToolDisplayMode("normal");
      expect(cyclePamToolDisplayMode()).toBe("compact");
      expect(() => setPamToolDisplayMode("unknown" as any)).toThrow("Unknown tool-box mode");
      setPamToolDisplayMode("normal");
      const expandedCall = pamToolCallRenderer({ name: "pam_status", label: "PAM Status" })({}, theme, { expanded: true, executionStarted: true, argsComplete: true }).render(160).join("\n");
      expect(expandedCall).toContain("No arguments.");
    } finally {
      setPamToolDisplayMode(previous);
    }
  });

  test("PAM display modes can force expanded/debug/audit/copy-friendly/answer-only rendering", () => {
    const previous = getPamToolDisplayMode();
    try {
      const renderers = pamToolRenderers({ name: "pam_call_agent", label: "PAM Call Agent" });
      const result = { content: [{ type: "text", text: "Only the answer." }], details: { status: "succeeded", runId: "run-1", invocationId: "inv-1", manifestId: "inv-1", manifestPath: "/tmp/inv-1.json", manifestRef: { sha256: "manifest-sha" }, policyId: "policy-1", policyHash: "policy-sha", policyDecision: { status: "allowed", reason: "allowlisted" }, replay: { eligible: false, reason: "missing snapshot" }, promptSnapshot: { ref: "prompt:abc", sha256: "prompt-sha" }, sessionId: "sess-1", sessionPath: "/tmp/session.jsonl" } };
      setPamToolDisplayMode("compact");
      expect(cyclePamToolDisplayMode()).toBe("expanded");
      setPamToolDisplayMode("compact");
      expect(renderers.renderCall({ agent: "scout", task: "x".repeat(2000) }, theme, { expanded: true, executionStarted: true, argsComplete: true }).render(200).join("\n")).not.toContain("Arguments:");
      expect(renderers.renderResult(result, { expanded: true }, theme).render(200).join("\n")).not.toContain("Response:");
      setPamToolDisplayMode("expanded");
      expect(renderers.renderResult(result, { expanded: false }, theme).render(200).join("\n")).toContain("Response:");
      setPamToolDisplayMode("debug");
      const debug = renderers.renderResult({ ...result, details: { ...result.details, activities: [{ type: "tool_execution_start" }] } }, { expanded: false }, theme, { toolCallId: "call-1", argsComplete: true, executionStarted: true }).render(200).join("\n");
      expect(debug).toContain("Debug:");
      expect(debug).toContain("argsComplete: true");
      expect(debug).toContain("executionStarted: true");
      expect(debug).toContain("activity type tool_execution_start: 1");
      setPamToolDisplayMode("audit");
      const audit = renderers.renderResult(result, { expanded: false }, theme).render(200).join("\n");
      expect(audit).toContain("Audit:");
      expect(audit).toContain("manifest: manifest:inv-1");
      expect(audit).toContain("manifest sha256: manifest-sha");
      expect(audit).toContain("prompt snapshot sha256: prompt-sha");
      expect(audit).toContain("policy: policy-1");
      expect(audit).toContain("policy decision: allowed");
      expect(audit).toContain("replay: not eligible");
      expect(audit).toContain("replay reason: missing snapshot");
      expect(audit).toContain("session: session:sess-1");
      setPamToolDisplayMode("copy-friendly");
      expect(renderers.renderResult(result, { expanded: false }, theme).render(200).join("\n")).toContain("PAM Invocation Summary");
      setPamToolDisplayMode("answer-only");
      const answerOnly = renderers.renderResult(result, { expanded: false }, theme).render(200).join("\n");
      expect(answerOnly).toContain("Only the answer.");
      expect(answerOnly).not.toContain("run-1");
    } finally {
      setPamToolDisplayMode(previous);
    }
  });

  test("tool renderer profiles add family badges from tool names", () => {
    expect(pamToolRenderers({ name: "pam_call_agent", label: "PAM Call Agent" }).renderCall({ agent: "scout" }, theme).render(120).join("\n")).toContain("[agent] PAM Call Agent");
    expect(pamToolRenderers({ name: "pam_spawn_agent", label: "PAM Spawn Agent" }).renderCall({ agent: "worker" }, theme).render(120).join("\n")).toContain("[bg] PAM Spawn Agent");
    expect(pamToolRenderers({ name: "pam_record_insight", label: "PAM Record Insight" }).renderCall({ kind: "decision" }, theme).render(120).join("\n")).toContain("[gov] PAM Record Insight");
    expect(pamToolRenderers({ name: "pam_audit", label: "PAM Audit" }).renderCall({ action: "tail" }, theme).render(120).join("\n")).toContain("[audit] PAM Audit");
    expect(pamToolRenderers({ name: "pam_list_agents", label: "PAM List Agent Definitions" }).renderCall({}, theme).render(120).join("\n")).toContain("[registry] PAM List Agent Definitions");
  });

  test("inspector menu supports documented keyboard shortcuts", () => {
    const selected: string[] = [];
    const menu = new SimpleMenu<string>("PAM Inspect", [], [
      { label: "Inspect run", value: "relation", group: "Relations", groupShortcut: "r" },
      { label: "Open timeline", value: "timeline", group: "Actions", groupShortcut: "a", shortcut: "t" },
      { label: "Open lineage", value: "lineage", group: "Actions", groupShortcut: "a", shortcut: "l" },
      { label: "Open topology", value: "topology", group: "Actions", groupShortcut: "a", shortcut: "g" }
    ], value => { if (value) selected.push(value); });

    expect(menu.render(120).join("\n")).toContain("tab sections");
    menu.handleInput("tab");
    menu.handleInput("enter");
    expect(selected).toContain("timeline");
    menu.handleInput("r");
    menu.handleInput("enter");
    expect(selected).toContain("relation");
    menu.handleInput("l");
    menu.handleInput("g");
    expect(selected).toEqual(expect.arrayContaining(["lineage", "topology"]));
  });
});
