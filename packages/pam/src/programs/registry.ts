import type { ServiceContext } from "../services/context";
import { executionLogForContext } from "../services/context";
import { buildDurableExecutionIndex } from "../kernel";
import { builtinProgramDefinitions, discoverProgramFiles, loadProgramFile, loadProgramFromPath, publicProgramRecord, type ProgramDiscoveryOptions } from "./loader";
export type { ProgramDiscoveryOptions } from "./loader";
import type { LoadedProgramDefinition, PamProgramDefinition, PamProgramSummary } from "./types";

export interface ProgramRegistryResult { programs: PamProgramDefinition[]; errors: Array<{ path?: string; message: string }> }
export interface LoadedProgramRegistryResult { programs: LoadedProgramDefinition[]; errors: Array<{ path?: string; message: string }> }

function dedupe(programs: LoadedProgramDefinition[]): LoadedProgramDefinition[] {
  const map = new Map<string, LoadedProgramDefinition>();
  for (const program of programs) map.set(program.id, program);
  return [...map.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export async function loadProgramRegistry(ctx: ServiceContext, options: ProgramDiscoveryOptions = {}): Promise<LoadedProgramRegistryResult> {
  const loaded: LoadedProgramDefinition[] = [...builtinProgramDefinitions()];
  const errors: Array<{ path?: string; message: string }> = [];
  for (const file of await discoverProgramFiles(ctx.store, options)) {
    try { loaded.push(await loadProgramFile(file, ctx.store)); }
    catch (error) { errors.push({ path: file.path, message: error instanceof Error ? error.message : String(error) }); }
  }
  return { programs: dedupe(loaded), errors };
}

export async function listProgramDefinitions(ctx: ServiceContext, options: ProgramDiscoveryOptions & { query?: string } = {}): Promise<ProgramRegistryResult> {
  const registry = await loadProgramRegistry(ctx, options);
  const query = options.query?.toLowerCase();
  const programs = registry.programs.map(publicProgramRecord).filter(program => !query || JSON.stringify(program).toLowerCase().includes(query));
  return { programs, errors: registry.errors };
}

export async function resolveProgramDefinition(ctx: ServiceContext, request: { program?: string; path?: string } & ProgramDiscoveryOptions): Promise<LoadedProgramDefinition> {
  if (request.path) return loadProgramFromPath(ctx.store, request.path);
  if (!request.program) throw new Error("Program id or --path is required");
  const registry = await loadProgramRegistry(ctx, request);
  const found = registry.programs.find(program => program.id === request.program);
  if (!found) throw new Error(`Unknown PAM program: ${request.program}${registry.errors.length ? ` (registry errors: ${registry.errors.map(e => e.message).join("; ")})` : ""}`);
  return found;
}

export async function showProgramDefinition(ctx: ServiceContext, id: string, options: ProgramDiscoveryOptions = {}): Promise<PamProgramSummary | undefined> {
  const registry = await loadProgramRegistry(ctx, options);
  const found = registry.programs.find(program => program.id === id);
  if (!found) return undefined;
  const durable = buildDurableExecutionIndex(await executionLogForContext(ctx).read({ branch: ctx.branch ?? "active", eventTypePrefix: "pam." }));
  const recentRuns = [...durable.programRunsById.values()]
    .filter(run => run.programId === found.id)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.programRunId.localeCompare(a.programRunId))
    .slice(0, 10)
    .map(run => ({ programRunId: run.programRunId, status: run.status, startedAt: run.startedAt, completedAt: run.completedAt }));
  return { ...publicProgramRecord(found), recentRuns };
}
