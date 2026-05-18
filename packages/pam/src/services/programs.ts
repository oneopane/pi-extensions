import type { ServiceContext } from "./context";
import { listProgramDefinitions, showProgramDefinition, loadProgramRegistry, type ProgramDiscoveryOptions } from "../programs/registry";
import { runProgram } from "../programs/runner";
import type { PamProgramDefinition, PamProgramSummary, RunProgramRequest, RunProgramResult } from "../programs/types";

export async function reloadProgramRegistryService(ctx: ServiceContext, options: ProgramDiscoveryOptions = {}): Promise<{ programs: PamProgramDefinition[]; errors: Array<{ path?: string; message: string }> }> {
  const result = await loadProgramRegistry(ctx, options);
  return { programs: result.programs.map(({ flow: _flow, trustedModule: _trusted, standardRunner: _runner, ...program }) => program), errors: result.errors };
}

export async function listProgramsService(ctx: ServiceContext, options: ProgramDiscoveryOptions & { query?: string } = {}): Promise<PamProgramDefinition[]> {
  return (await listProgramDefinitions(ctx, options)).programs;
}

export async function showProgramService(ctx: ServiceContext, id: string, options: ProgramDiscoveryOptions = {}): Promise<PamProgramSummary | undefined> {
  return showProgramDefinition(ctx, id, options);
}

export async function runProgramService(ctx: ServiceContext, request: RunProgramRequest): Promise<RunProgramResult> {
  return runProgram(ctx, request);
}
