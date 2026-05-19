import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { zodIssuesToSchemaIssues } from "../sdk/schema";
import type { PamObjectProjection } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { runProgramService } from "../services/programs";
import { resolveProgramDefinition } from "../programs/registry";
import { collectSchemaInput } from "./schemaForm";
import { openPamObjectInspector, sendProjectionMessage } from "./inspectView";

export interface ProgramWizardArgs { program?: string; path?: string; input?: unknown; policy?: string; model?: string; timeoutMs?: number; mode?: "normal" | "dry-run" | "shadow"; context?: string; artifacts?: string[] }
function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = contextObject(ctx).ui; if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level); }
async function maybeInput(ctx: unknown, title: string, placeholder: string, current?: string): Promise<string | undefined> { if (current) return current; if (!hasUi(ctx) || typeof contextObject(ctx).ui?.input !== "function") return undefined; const value = await contextObject(ctx).ui.input(title, placeholder); return typeof value === "string" && value.trim() ? value.trim() : undefined; }

async function confirmTrusted(ctx: unknown, program: Awaited<ReturnType<typeof resolveProgramDefinition>>): Promise<boolean> {
  if (program.kind !== "trusted-typescript") return true;
  const message = [
    "About to execute trusted local TypeScript program.",
    "",
    `Program: ${program.id}`,
    `Path: ${program.sourcePath ?? "(unknown)"}`,
    `Hash: sha256:${program.sourceHash ?? "unknown"}`,
    `Trust origin: ${program.trustOrigin}`,
    "Runtime: trusted-typescript",
    "",
    "Loading this program is equivalent to running project code.",
    "",
    "Continue?"
  ].join("\n");
  if (!hasUi(ctx) || typeof contextObject(ctx).ui?.confirm !== "function") throw new Error(message);
  return Boolean(await contextObject(ctx).ui.confirm("Trusted TypeScript PAM program", message));
}

export async function openProgramWizard(pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext, args: ProgramWizardArgs): Promise<PamObjectProjection | undefined> {
  const program = await resolveProgramDefinition(serviceCtx, { program: args.program, path: args.path });
  const formSchema = program.inputFormSchema ?? program.inputSchema;
  const input = await collectSchemaInput(ctx, { title: `Input for program ${program.id}`, schema: formSchema, initial: args.input });
  if (input === undefined) { notify(ctx, "PAM program run cancelled: no input submitted", "warning"); return undefined; }
  if (program.inputFormSchema) {
    const validation = (program.inputFormSchema as any).safeParse(input);
    if (!validation.success) {
      const issues = zodIssuesToSchemaIssues(validation.error.issues);
      throw new Error(`PAM program input schema invalid: ${issues.map(issue => `${issue.path}: ${issue.message}`).join("; ")}`);
    }
  }
  const policy = await maybeInput(ctx, "Program policy override", "blank = program default", args.policy);
  const model = await maybeInput(ctx, "Program model override", "blank = program/default model", args.model);
  const timeoutText = args.timeoutMs ? String(args.timeoutMs) : await maybeInput(ctx, "Timeout (ms)", "blank = default");
  const timeoutMs = timeoutText ? Number(timeoutText) : undefined;
  if (timeoutText && (!Number.isFinite(timeoutMs) || timeoutMs! <= 0)) throw new Error(`Invalid timeoutMs: ${timeoutText}`);
  const trustedTypescriptConfirmed = await confirmTrusted(ctx, program);
  if (!trustedTypescriptConfirmed) { notify(ctx, "PAM program run cancelled", "warning"); return undefined; }
  notify(ctx, `Running PAM program ${program.id}...`, "info");
  const result = await runProgramService(serviceCtx, { program: args.path ? undefined : program.id, path: args.path, input, policy, model, timeoutMs, mode: args.mode, context: args.context, artifacts: args.artifacts, trustedTypescriptConfirmed });
  notify(ctx, `PAM program ${result.status}: programRun=${result.programRunId}`, result.status === "succeeded" || result.status === "exhausted" ? "success" : result.status === "blocked" || result.status === "failed" ? "error" : "info");
  const projection = result.programRunId ? await openPamObjectInspector(pi, ctx, serviceCtx, { type: "programRun", id: result.programRunId }, { interactive: false }) : undefined;
  if (projection) sendProjectionMessage(pi, projection, `PAM program ${result.status}: ${program.id} → ${result.programRunId}`);
  return projection;
}
