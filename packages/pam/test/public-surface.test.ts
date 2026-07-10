import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import persistentAgentMesh from "../index";
import { commandParts, getPamStore } from "../src/registerSupport";
import { formatPamCommandHelp, pamCommandByName } from "../src/ui/commandMetadata";
import { MeshStore, now, sha256Text } from "../src/store";
import { callAgentService, serviceContext } from "../src/services";
import type { InvocationManifest } from "../src/types";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-public-surface-test-")); return new MeshStore(join(root, "store"), root); }

describe("typed public extension surface", () => {
  test("registers typed runtime tools and does not expose validate_work", () => {
    const tools: string[] = [];
    const commands: string[] = [];
    const pi: any = {
      on() {},
      registerTool(tool: any) { tools.push(tool.name); },
      registerCommand(name: string) { commands.push(name); },
      registerMessageRenderer() {}
    };
    const previousSurface = process.env.PAM_TOOL_SURFACE;
    process.env.PAM_TOOL_SURFACE = "both";
    try { persistentAgentMesh(pi); } finally { previousSurface === undefined ? delete process.env.PAM_TOOL_SURFACE : process.env.PAM_TOOL_SURFACE = previousSurface; }
    expect(tools).toContain("pam_registry");
    expect(tools).toContain("pam_reload_registry");
    expect(tools).toContain("pam_list_agents");
    expect(tools).toContain("pam_show_agent");
    expect(tools).toContain("pam_list_prompts");
    expect(tools).toContain("pam_show_prompt");
    expect(tools).toContain("pam_list_policies");
    expect(tools).toContain("pam_show_policy");
    expect(tools).toContain("pam_create_agent");
    expect(tools).toContain("pam_edit_agent");
    expect(tools).toContain("pam_approve_agent_revision");
    expect(tools).toContain("pam_run_typed");
    expect(tools).toContain("pam_run_composite");
    expect(tools).toContain("pam_spawn_agent");
    expect(tools).toContain("pam_agent_status");
    expect(tools).toContain("pam_await_agent");
    expect(tools).toContain("pam_interrupt_agent");
    expect(tools).toContain("pam_resume_agent");
    expect(tools).toContain("pam_jobs");
    expect(tools).toContain("pam_run");
    expect(tools).toContain("pam_registry_compact");
    expect(tools).toContain("pam_scratchpad");
    expect(tools).toContain("pam_flow");
    expect(tools).toContain("pam_doctor");
    expect(tools).not.toContain("pam_validate_work");
    expect(commands).toContain("pam");
    for (const command of ["pam:help", "pam:search", "pam:list", "pam:attention", "pam:topology", "pam:timeline", "pam:lineage", "pam:diff", "pam:policy:explain", "pam:monitor", "pam:manifest", "pam:replay", "pam:prompts", "pam:approve", "pam:artifact:excerpt", "pam:fb:note", "pam:latest", "pam:failures", "pam:inbox", "pam:interrupt", "pam:resume", "pam:doctor", "pam:work"]) expect(commands).toContain(command);
  });

  test("registered command descriptions are action-oriented", () => {
    const specs: Record<string, any> = {};
    persistentAgentMesh({ on() {}, registerTool() {}, registerMessageRenderer() {}, registerCommand(name: string, spec: any) { specs[name] = spec; } } as any);
    expect(Object.values(specs).some((spec: any) => String(spec.description ?? "").includes("Shortcut for"))).toBe(false);
  });

  test("command parser and help metadata cover nested canonical commands", () => {
    expect(commandParts("run repo --input '{\"task\": \"hello world\"}' --mode dry-run")).toEqual(["run", "repo", "--input", '{"task": "hello world"}', "--mode", "dry-run"]);
    expect(formatPamCommandHelp(pamCommandByName("fb note")!)).toContain("--topic <id>");
    expect(formatPamCommandHelp(pamCommandByName("registry reload")!)).toContain("--project-root <path>");
    expect(formatPamCommandHelp(pamCommandByName("policy explain")!)).toContain("Usage: /pam policy explain <ref>");
    expect(formatPamCommandHelp(pamCommandByName("work")!)).toContain("/pam work route");
    expect(formatPamCommandHelp(pamCommandByName("fb iteration")!)).toContain("--worker <n>");
    expect(formatPamCommandHelp(pamCommandByName("audit gates")!)).toContain("--artifact <path>");
    expect(formatPamCommandHelp(pamCommandByName("artifact link")!)).toContain("--mime <mime>");
    expect(formatPamCommandHelp(pamCommandByName("inbox read")!)).toContain("<message-id>");
    expect(pamCommandByName("manual")?.aliases ?? []).not.toContain("/pam help");
  });

  test("unknown semantic role names fail clearly instead of auto-creating known roles", async () => {
    const store = await tempStore();
    await expect(callAgentService(serviceContext(store), { agent: "worker", task: "should not auto-create", mode: "dry-run" })).rejects.toThrow("No typed agent definition is registered");
    const state = await store.load();
    expect(state.agents["pam-agent-worker"]).toBeUndefined();
  });

  test("canonical PAM command map dispatches attention monitor diff and run projection paths", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-command-map-test-"));
    const previousStoreDir = process.env.PAM_STORE_DIR;
    const previousLogDir = process.env.PAM_LOG_DIR;
    const previousStoreBackend = process.env.PAM_STORE_BACKEND;
    process.env.PAM_STORE_DIR = join(root, "store");
    process.env.PAM_STORE_BACKEND = "json";
    process.env.PAM_LOG_DIR = join(root, "logs");
    try {
      let pamHandler: any;
      const sent: any[] = [];
      const specs: Record<string, any> = {};
      const pi: any = { on() {}, registerTool() {}, registerMessageRenderer() {}, sendMessage(message: any) { sent.push(message); }, registerCommand(name: string, spec: any) { specs[name] = spec; if (name === "pam") pamHandler = spec.handler; } };
      persistentAgentMesh(pi);
      const store = getPamStore(process.env.PAM_STORE_DIR, root);
      await store.init();
      const at = now();
      const manifestA: InvocationManifest = { invocationId: "inv-a", runId: "run-1", taskId: "task-1", agentId: "agent-1", revisionId: "rev-a", agentDefinitionHash: "ha", renderedSystemPrompt: { path: "/tmp/s", sha256: "s" }, renderedTaskPrompt: { path: "/tmp/t", sha256: "t" }, promptFragmentRefs: [], promptFragmentHashes: {}, availableTools: ["read"], toolSchemasHash: "tools", toolPromptSnippetsHash: "snips", policyId: "policy-a", policyHash: "pa", policyRenderedConfig: {}, modelConfig: {}, modelId: "model-a", inputHash: "input-a", createdAt: at };
      const manifestB = { ...manifestA, invocationId: "inv-b", revisionId: "rev-b", policyId: "policy-b", modelId: "model-b", inputHash: "input-b" };
      await mkdir(store.invocationManifestsDir, { recursive: true });
      await writeFile(join(store.invocationManifestsDir, "inv-a.json"), `${JSON.stringify(manifestA, null, 2)}\n`);
      await writeFile(join(store.invocationManifestsDir, "inv-b.json"), `${JSON.stringify(manifestB, null, 2)}\n`);
      const handoffPath = join(root, "handoff.json");
      await writeFile(handoffPath, JSON.stringify({ schemaVersion: "1.0.0", artifactType: "handoff", artifactId: "handoff-1", runId: "run-1", producedBy: "test", generatedAt: at, status: "complete", from: "tester", to: "validator", requiredInputs: [], scope: "command alias test" }));
      await store.update("seed.command-map", state => {
        state.runs["run-1"] = { runId: "run-1", status: "failed", rootTaskIds: ["task-1"], createdAt: at, updatedAt: at };
        state.tasks["task-1"] = { taskId: "task-1", runId: "run-1", agentId: "agent-1", prompt: "work", status: "failed", depth: 0, remainingDepth: 1, createdAt: at, updatedAt: at };
        state.invocations ??= {};
        state.invocations["inv-a"] = { invocationId: "inv-a", runId: "run-1", targetAgentId: "agent-1", taskId: "task-1", status: "failed", createdAt: at, updatedAt: at, session: { sessionId: "s", bindingStatus: "missing", interactable: false }, manifestRef: { path: join(store.invocationManifestsDir, "inv-a.json"), sha256: sha256Text(`${JSON.stringify(manifestA, null, 2)}\n`) } };
      });
      const notifications: string[] = [];
      const ctx = { hasUI: true, ui: { notify: (message: string) => notifications.push(message), custom: async () => null, select: async (_title: string, labels: string[]) => labels[0], setStatus() {}, setWidget() {} } };

      await pamHandler("attention", ctx);
      await pamHandler("monitor run-1", ctx);
      await pamHandler("diff inv-a inv-b", ctx);
      await pamHandler("run --run run-1", ctx);
      await pamHandler("run show run:run-1", ctx);
      await pamHandler("fb note selftest note --topic ux", ctx);
      await pamHandler("fb annotate trailing annotation words", ctx);
      await pamHandler("fb protocol ux protocol words", ctx);
      await pamHandler("fb iteration --worker 2 --validator 1 --reason tune", ctx);
      await pamHandler("fb oracle --kind governance --question route?", ctx);
      await pamHandler("fb parallel --plan-id p1 --items a,b", ctx);
      await pamHandler("fb list --n 10", ctx);
      await pamHandler("registry agents", ctx);
      await pamHandler("policy list", ctx);
      await pamHandler("help inbox", ctx);
      await pamHandler("help fb iteration", ctx);
      await specs["pam:schema"].handler(`--artifact ${handoffPath} --definition handoff`, ctx);
      await specs["pam:fb:annotate"].handler("shortcut trailing annotation", ctx);
      await pamHandler("fb list --n 20", ctx);

      expect(sent.some(message => message.customType === "pam-object-projection" && message.details?.projection?.ref?.type === "attentionItem")).toBe(true);
      expect(notifications.some(message => message.includes("Manifest diff inv-a ↔ inv-b"))).toBe(true);
      expect(notifications.filter(message => message.includes("Opening PAM run projection")).length).toBeGreaterThanOrEqual(1);
      expect(notifications.some(message => message.includes("No matching typed PAM agents."))).toBe(true);
      expect(notifications.some(message => message.includes("Usage: /pam inbox"))).toBe(true);
      expect(notifications.some(message => message.includes("Usage: /pam fb iteration"))).toBe(true);
      expect(notifications.some(message => message.includes("Schema validation passed"))).toBe(true);
      expect(notifications.some(message => message.includes("selftest note") && message.includes("protocol words") && message.includes("trailing annotation words") && message.includes("shortcut trailing annotation"))).toBe(true);
      expect(sent.some(message => message.customType === "pam-object-projection" && message.details?.projection?.ref?.type === "run")).toBe(true);
    } finally {
      if (previousStoreDir === undefined) delete process.env.PAM_STORE_DIR;
      else process.env.PAM_STORE_DIR = previousStoreDir;
      if (previousLogDir === undefined) delete process.env.PAM_LOG_DIR;
      else process.env.PAM_LOG_DIR = previousLogDir;
      if (previousStoreBackend === undefined) delete process.env.PAM_STORE_BACKEND;
      else process.env.PAM_STORE_BACKEND = previousStoreBackend;
    }
  });

  test("PAM status renderer returns a TUI component", () => {
    let renderer: any;
    const pi: any = {
      on() {},
      registerTool() {},
      registerCommand() {},
      registerMessageRenderer(customType: string, fn: any) {
        if (customType === "pam-status-snapshot") renderer = fn;
      }
    };
    persistentAgentMesh(pi);
    expect(renderer).toBeFunction();
    const component = renderer({ content: "status", details: { ok: true } }, { expanded: false }, { fg: (_name: string, text: string) => text });
    expect(component).toBeTruthy();
    expect(component.render).toBeFunction();
  });

  test("public barrels stay stable and do not expose core modules accidentally", async () => {
    const services = await import("../src/services");
    const sdk = await import("../src/sdk");
    expect(services.callAgentService).toBeFunction();
    expect(services.serviceContext).toBeFunction();
    expect(sdk.defineAgent).toBeFunction();
    expect(sdk.createFlow).toBeFunction();
    expect("InvocationRunner" in services).toBe(false);
    expect("RuntimeRepo" in services).toBe(false);
    expect("compileEffectivePolicy" in services).toBe(false);
  });

  test("core dispatch source has no known-role allowlist", async () => {
    const source = await readFile(join(import.meta.dir, "..", "src", "services", "dispatch.ts"), "utf8");
    expect(source).not.toContain("KNOWN_AGENT_ROLES");
  });

  test("spawn tool wording is executor-backed, not detached-only", async () => {
    const source = await readFile(join(import.meta.dir, "..", "src", "registerCoreTools.ts"), "utf8");
    expect(source).toContain("Start a PAM agent invocation through the PAM executor");
    expect(source).not.toContain("Start a PAM agent invocation in a detached background runner");
    expect(source).toContain("Detached fallback resume is blocking");
  });
});
