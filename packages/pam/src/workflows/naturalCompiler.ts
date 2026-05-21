import { buildNaturalWorkflowCompilerPrompt } from "./prompts";
import { validatePamWorkflowTypeScript } from "./tsValidator";
import type { ServiceContext } from "../services";
import type { PamWorkflowDiagnostic } from "./types";

export interface NaturalWorkflowCompilerModel { complete(prompt: string): Promise<{ text: string; model?: string; metadata?: Record<string, unknown> }> }
export interface NaturalWorkflowCompileOptions { model?: NaturalWorkflowCompilerModel; compiler?: NaturalWorkflowCompilerModel; mockSource?: string }
export interface NaturalWorkflowCompileResult { source: string; prompt: string; model?: string; metadata?: Record<string, unknown>; diagnostics: PamWorkflowDiagnostic[]; ok: boolean }

function stripFences(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:typescript|ts)?\s*([\s\S]*?)\s*```$/i);
  return (match ? match[1] : trimmed).trim();
}

async function importPiSdk(): Promise<any> {
  try { return await import("@earendil-works/pi-coding-agent"); }
  catch (error) {
    try { return await import("/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js"); }
    catch { throw error; }
  }
}

function parseModelSpec(model?: string): { provider: string; id: string } | undefined {
  if (!model) return undefined;
  const slash = model.indexOf("/");
  if (slash <= 0 || slash >= model.length - 1) return undefined;
  return { provider: model.slice(0, slash), id: model.slice(slash + 1) };
}

function resolveSdkModel(sdk: any, model?: string): { model?: unknown; authStorage?: unknown; modelRegistry?: unknown } {
  const spec = parseModelSpec(model);
  if (!spec) return {};
  const AuthStorage = sdk.AuthStorage;
  const ModelRegistry = sdk.ModelRegistry;
  if (typeof AuthStorage?.create !== "function" || typeof ModelRegistry?.create !== "function") return {};
  const authStorage = AuthStorage.create();
  const modelRegistry = ModelRegistry.create(authStorage);
  const resolved = typeof modelRegistry.find === "function" ? modelRegistry.find(spec.provider, spec.id) : undefined;
  return resolved ? { model: resolved, authStorage, modelRegistry } : {};
}

function createSdkNaturalWorkflowCompiler(ctx: ServiceContext, modelSpec?: string): NaturalWorkflowCompilerModel {
  return {
    async complete(prompt: string) {
      const sdk = await importPiSdk();
      const createAgentSession = (sdk as any).createAgentSession;
      const SessionManager = (sdk as any).SessionManager;
      if (typeof createAgentSession !== "function") throw new Error("Pi SDK createAgentSession export is unavailable for workflow compiler");
      const sessionManager = SessionManager?.create ? SessionManager.create(ctx.store.cwd) : SessionManager?.inMemory?.();
      const created = await createAgentSession({ cwd: ctx.store.cwd, sessionManager, ...resolveSdkModel(sdk, modelSpec) });
      const session = created.session;
      const events: unknown[] = [];
      let text = "";
      const unsubscribe = typeof session.subscribe === "function" ? session.subscribe((event: any) => {
        events.push(event);
        if (event?.type === "message_update" && event?.assistantMessageEvent?.type === "text_delta") text += String(event.assistantMessageEvent.delta ?? "");
      }) : undefined;
      try {
        await session.prompt(prompt, { source: "pam-workflow-compiler" } as any);
      } finally {
        if (typeof unsubscribe === "function") unsubscribe();
        try { session?.dispose?.(); } catch {}
      }
      return { text: text || events.map(event => JSON.stringify(event)).join("\n"), model: modelSpec ? `sdk:${modelSpec}` : "sdk", metadata: { eventCount: events.length } };
    }
  };
}

function unavailable(prompt: string): NaturalWorkflowCompileResult {
  return { source: "", prompt, model: "unavailable", metadata: { unavailable: true }, ok: false, diagnostics: [{ severity: "error", code: "compiler_unavailable", message: "Natural workflow compiler is unavailable. Provide mockSource/test compiler, set PAM_WORKFLOW_COMPILER_RESPONSE, or configure PAM_WORKFLOW_COMPILER_MODEL; preview before running." }] };
}

function failed(prompt: string, error: unknown): NaturalWorkflowCompileResult {
  return { source: "", prompt, model: "failed", ok: false, diagnostics: [{ severity: "error", code: "compiler_failed", message: error instanceof Error ? error.message : String(error) }] };
}

export async function compileNaturalWorkflow(ctx: ServiceContext, spec: string, options: NaturalWorkflowCompileOptions = {}): Promise<NaturalWorkflowCompileResult> {
  const prompt = await buildNaturalWorkflowCompilerPrompt(ctx, spec);
  const adapter = options.compiler ?? options.model ?? (process.env.PAM_WORKFLOW_COMPILER_MODEL ? createSdkNaturalWorkflowCompiler(ctx, process.env.PAM_WORKFLOW_COMPILER_MODEL) : undefined);
  try {
    const response = options.mockSource !== undefined
      ? { text: options.mockSource, model: "mock" }
      : process.env.PAM_WORKFLOW_COMPILER_RESPONSE !== undefined
        ? { text: process.env.PAM_WORKFLOW_COMPILER_RESPONSE, model: "env" }
        : adapter
          ? await adapter.complete(prompt)
          : undefined;
    if (!response) return unavailable(prompt);
    const source = stripFences(response.text);
    const validation = validatePamWorkflowTypeScript(source);
    return { source, prompt, model: response.model, metadata: response.metadata, diagnostics: validation.diagnostics, ok: validation.ok };
  } catch (error) {
    return failed(prompt, error);
  }
}
