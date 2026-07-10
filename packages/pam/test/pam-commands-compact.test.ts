import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import persistentAgentMesh from "../index";
import { pamCommandByName } from "../src/ui/commandMetadata";

const oldEnv: Record<string, string | undefined> = {};
for (const key of ["PAM_STORE_DIR", "PAM_LOG_DIR", "PAM_FAKE_SDK_DISPATCH", "PAM_FAKE_STRUCTURED_OUTPUT_JSON", "PAM_DAEMON_DISABLED"] as const) oldEnv[key] = process.env[key];
const originalCwd = process.cwd();

beforeEach(() => { process.env.PAM_FAKE_SDK_DISPATCH = "1"; process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" }); process.env.PAM_DAEMON_DISABLED = "1"; });
afterEach(() => { process.chdir(originalCwd); for (const [k, v] of Object.entries(oldEnv)) v === undefined ? delete process.env[k] : process.env[k] = v; });

function registerPamHandler(): any {
  let handler: any;
  persistentAgentMesh({ on() {}, registerTool() {}, registerMessageRenderer() {}, registerCommand(name: string, spec: any) { if (name === "pam") handler = spec.handler; } } as any);
  return handler;
}

function ctx(messages: string[]) { return { hasUI: true, ui: { notify(message: string) { messages.push(message); }, setStatus() {}, setWidget() {} } }; }

describe("compact /pam command aliases", () => {
  test("metadata exposes compact flow and aliases", () => {
    expect(pamCommandByName("flow")?.usage).toContain("/pam flow");
    expect(pamCommandByName("registry")?.aliases ?? []).toContain("/pam route");
    expect(pamCommandByName("jobs")?.usage).toContain("cancel");
    expect(pamCommandByName("scratchpad")?.usage).toContain("scratchpad preview|run");
    expect(pamCommandByName("scratchpad")?.flags ?? []).toContain("--mode <read|verify|write>");
    expect(pamCommandByName("scratchpad preview")?.usage).toContain("--source-file");
    expect(pamCommandByName("scratchpad preview")?.flags ?? []).toContain("--mode <read|verify|write>");
    expect(pamCommandByName("scratchpad run")?.flags ?? []).toContain("--preview-hash <hash>");
    expect(pamCommandByName("scratchpad run")?.flags ?? []).toContain("--mode <read|verify|write>");
    expect(pamCommandByName("scratchpad show")?.aliases ?? []).toContain("/pam sp show <id>");
    expect(pamCommandByName("work")?.aliases ?? []).toContain("/pam:work");
    expect(pamCommandByName("work")?.usage).toContain("background <target>");
  });
  test("registers pam command handler", () => {
    expect(registerPamHandler()).toBeFunction();
  });
  test("dispatches compact status id and avoids treating freeform run text as a target", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-commands-compact-"));
    process.env.PAM_STORE_DIR = join(root, "store");
    process.env.PAM_LOG_DIR = join(root, "logs");
    process.chdir(root);
    const handler = registerPamHandler();
    const messages: string[] = [];

    await handler("status bg-missing", ctx(messages));
    expect(messages.at(-1)).toContain("PAM command failed: Unknown background invocation");
    expect(messages.at(-1)).not.toContain("PAM status:");

    await handler("run summarize this repository", ctx(messages));
    expect(messages.at(-1)).toContain("No known PAM target 'summarize'");
    expect(messages.at(-1)).toContain("/pam route");
  });
  test("/pam scratchpad show routes to compact scratchpad introspection", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-commands-scratchpad-"));
    process.env.PAM_STORE_DIR = join(root, "store");
    process.env.PAM_LOG_DIR = join(root, "logs");
    process.chdir(root);
    const handler = registerPamHandler();
    const messages: string[] = [];
    await handler("scratchpad show flow-missing", ctx(messages));
    expect(messages.at(-1)).toContain("PAM scratchpad show missing");
    expect(messages.at(-1)).toContain("programRun=flow-missing");

    await handler("sp", ctx(messages));
    expect(messages.at(-1)).toContain("Usage: /pam scratchpad preview|run");

    const sourcePath = join(root, "scratch.ts");
    await writeFile(sourcePath, `export default async function run(ctx){ await ctx.phase("cli"); await ctx.log("from cli"); return { status: "succeeded", value: ctx.input.value }; }`);
    await handler(`scratchpad preview --source-file ${sourcePath}`, ctx(messages));
    expect(messages.at(-1)).toContain("preview ok");
    expect(messages.at(-1)).toContain("previewHash=");

    await handler(`scratchpad run --source-file ${sourcePath} --input '{"value":"ok"}'`, ctx(messages));
    expect(messages.at(-1)).toContain("PAM scratchpad succeeded");
    expect(messages.at(-1)).toContain("cli");
    expect(messages.at(-1)).toContain('"value": "ok"');

    const verifierPath = join(root, "verify-scratch.ts");
    await writeFile(verifierPath, `export default async function run(ctx){ await ctx.phase("verify"); await ctx.defineAgent("checker", { instructions: "Return ok", outputSchema: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] } }); const result = await ctx.agent("checker", { task: ctx.input.value }, { label: "check" }); return { status: result.status, result: ctx.outputOnly(result) }; }`);
    await handler(`scratchpad preview --source-file ${verifierPath} --mode verify`, ctx(messages));
    expect(messages.at(-1)).toContain("preview ok");
    await handler(`scratchpad run --source-file ${verifierPath} --mode verify --input '{"value":"ok"}'`, ctx(messages));
    expect(messages.at(-1)).toContain("PAM scratchpad succeeded");
    expect(messages.at(-1)).toContain("policy verify");
  });

  test("/pam doctor and pam:doctor use compact doctor", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-commands-doctor-"));
    process.env.PAM_STORE_DIR = join(root, "store");
    process.env.PAM_LOG_DIR = join(root, "logs");
    process.chdir(root);
    let pamHandler: any;
    const specs: Record<string, any> = {};
    persistentAgentMesh({ on() {}, registerTool() {}, registerMessageRenderer() {}, registerCommand(name: string, spec: any) { specs[name] = spec; if (name === "pam") pamHandler = spec.handler; } } as any);
    const messages: string[] = [];
    await pamHandler("doctor workflow --format json", ctx(messages));
    expect(messages.at(-1)).toContain('"scope": "workflow"');
    await specs["pam:doctor"].handler("workflow --format json", ctx(messages));
    expect(messages.at(-1)).toContain('"scope": "workflow"');
    expect(messages.at(-1)).not.toContain("completion cache:");
  });
  test("/pam work exposes role-neutral work modes", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-commands-work-"));
    process.env.PAM_STORE_DIR = join(root, "store");
    process.env.PAM_LOG_DIR = join(root, "logs");
    process.chdir(root);
    const specs: Record<string, any> = {};
    let pamHandler: any;
    persistentAgentMesh({ on() {}, registerTool() {}, registerMessageRenderer() {}, registerCommand(name: string, spec: any) { specs[name] = spec; if (name === "pam") pamHandler = spec.handler; } } as any);
    const messages: string[] = [];

    await pamHandler("work help", ctx(messages));
    expect(messages.at(-1)).toContain("Usage: /pam work route");

    await pamHandler("work route update docs", ctx(messages));
    expect(messages.at(-1)).toContain("PAM work route for: update docs");

    await specs["pam:work"].handler("run missing-target do it", ctx(messages));
    expect(messages.at(-1)).toContain("status=issues");
    expect(messages.at(-1)).toContain("issues=unknown-target");
    expect(messages.at(-1)).toContain("target=missing-target");
  });

  test("dispatches known target runs through compact pam_run", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-commands-known-run-"));
    process.env.PAM_STORE_DIR = join(root, "store");
    process.env.PAM_LOG_DIR = join(root, "logs");
    await mkdir(join(root, "store", "invocations"), { recursive: true });
    await mkdir(join(root, "store", "invocations", "manifests"), { recursive: true });
    process.chdir(root);
    const sdkUrl = pathToFileURL(join(originalCwd, "src", "sdk.ts")).href;
    const dir = join(root, ".pi", "pam", "agents");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "known-agent.ts"), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: "known-agent", description: "Known", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), defaults: { policy: "read-only" }, system: prompt.text("x"), task: ctx => ctx.input.task });`);
    const handler = registerPamHandler();
    const messages: string[] = [];
    await handler("reload", ctx(messages));
    await handler("run known-agent hello", ctx(messages));
    expect(messages.at(-1)).toContain("run=");
    expect(messages.at(-1)).not.toContain("No known PAM target");
  });
});
