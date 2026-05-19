import { randomUUID } from "node:crypto";
import { isTypedSchema, z } from "../sdk/schema";
import { executeFlowProgramIR } from "../kernel/flow-ir";
import { executionLogForContext, type ServiceContext } from "../services/context";
import type { LoadedProgramDefinition, RunProgramRequest, RunProgramResult } from "./types";
import { resolveProgramDefinition } from "./registry";

function programRunIdFor(programId: string): string { return `program-${programId.replace(/[^a-zA-Z0-9._:-]+/g, "-")}-${randomUUID()}`; }
function resultStatus(status: string): RunProgramResult["status"] { return ["succeeded", "failed", "blocked", "cancelled", "output_invalid", "exhausted"].includes(status) ? status as any : status === "paused" ? "cancelled" : "failed"; }
function validateInput(program: LoadedProgramDefinition, input: unknown): unknown {
  if (!program.inputSchema) return input ?? {};
  const validation = (isTypedSchema(program.inputSchema) ? program.inputSchema : z.jsonSchema(program.inputSchema)).safeParse(input ?? {});
  if (!validation.success) throw new Error(`PAM program input schema invalid: ${((validation as any).issues ?? []).map((issue: any) => `${issue.path}: ${issue.message}`).join("; ")}`);
  return validation.data;
}
function validateOutput(program: LoadedProgramDefinition, output: unknown): void {
  if (!program.outputSchema) return;
  const validation = (isTypedSchema(program.outputSchema) ? program.outputSchema : z.jsonSchema(program.outputSchema)).safeParse(output);
  if (!validation.success) throw new Error(`PAM program output schema invalid: ${((validation as any).issues ?? []).map((issue: any) => `${issue.path}: ${issue.message}`).join("; ")}`);
}

export async function runLoadedProgram(ctx: ServiceContext, program: LoadedProgramDefinition, request: RunProgramRequest = {}): Promise<RunProgramResult> {
  if (program.status !== "available") return { status: "blocked", programId: program.id, programRunId: "", error: `Program ${program.id} is ${program.status}` };
  if (program.kind === "trusted-typescript" && !request.trustedTypescriptConfirmed) return { status: "blocked", programId: program.id, programRunId: "", error: "Trusted TypeScript program execution requires explicit trusted-local confirmation" };
  const input = validateInput(program, request.input);
  const programRunId = programRunIdFor(program.id);
  const runCtx = { serviceContext: ctx, programRunId, input, policy: request.policy ?? program.defaultPolicy, model: request.model ?? program.defaultModel, mode: request.mode, timeoutMs: request.timeoutMs, context: request.context, artifacts: request.artifacts };
  try {
    let output: unknown;
    let status: RunProgramResult["status"] = "succeeded";
    if (program.kind === "standard-behavior") {
      if (!program.standardRunner) throw new Error(`Standard program ${program.id} has no runner`);
      output = await program.standardRunner(runCtx);
      status = resultStatus(String((output as any)?.status ?? "succeeded"));
    } else if (program.kind === "flow-ir") {
      if (!program.flow) throw new Error(`Flow IR program ${program.id} has no loaded IR`);
      const result = await executeFlowProgramIR(program.flow, { log: executionLogForContext(ctx), programRunId, input: input as any });
      output = result.output;
      status = result.status;
    } else {
      if (!program.trustedModule) throw new Error(`Trusted TypeScript program ${program.id} has no loaded module`);
      await executionLogForContext(ctx).append("pam.program_run.started", { programRunId, programId: program.id, input, sourcePath: program.sourcePath, sourceHash: program.sourceHash, trustOrigin: program.trustOrigin, runtime: "trusted-typescript" }, { eventId: `${programRunId}:program_run.started`, causality: { programRunId } });
      output = await program.trustedModule.run(runCtx as any);
      if (program.trustedModule.output) program.trustedModule.output.parse(output);
      await executionLogForContext(ctx).append("pam.program_run.completed", { programRunId, programId: program.id, output }, { eventId: `${programRunId}:program_run.completed`, causality: { programRunId } });
    }
    validateOutput(program, output);
    return { status, programId: program.id, programRunId, output };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (program.kind !== "flow-ir") await executionLogForContext(ctx).append("pam.program_run.failed", { programRunId, programId: program.id, error: message }, { eventId: `${programRunId}:program_run.failed`, causality: { programRunId } }).catch(() => undefined);
    return { status: message.includes("output schema") ? "output_invalid" : "failed", programId: program.id, programRunId, error: message };
  }
}

export async function runProgram(ctx: ServiceContext, request: RunProgramRequest): Promise<RunProgramResult> {
  const program = await resolveProgramDefinition(ctx, { program: request.program, path: request.path });
  return runLoadedProgram(ctx, program, request);
}
