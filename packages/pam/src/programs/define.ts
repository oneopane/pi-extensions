import { normalizeSchema } from "../sdk/schema";
import type { TrustedProgramDefinition } from "./types";

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/;

export function defineProgram<TInput = unknown, TOutput = unknown>(definition: Omit<TrustedProgramDefinition<TInput, TOutput>, "__pamDefinition" | "input" | "output"> & { input?: unknown; output?: unknown }): TrustedProgramDefinition<TInput, TOutput> {
  if (typeof definition.id !== "string" || !ID_PATTERN.test(definition.id)) throw new Error("program.id must be a non-empty stable identifier");
  if (definition.description !== undefined && typeof definition.description !== "string") throw new Error("program.description must be a string");
  if (typeof definition.run !== "function") throw new Error("program.run must be a function");
  return {
    ...definition,
    __pamDefinition: "program",
    input: definition.input === undefined ? undefined : normalizeSchema<TInput>(definition.input),
    output: definition.output === undefined ? undefined : normalizeSchema<TOutput>(definition.output)
  };
}

export function isProgramDefinition(value: unknown): value is TrustedProgramDefinition {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value) && (value as any).__pamDefinition === "program";
}

export function validateProgramDefaultExport(value: unknown): TrustedProgramDefinition {
  if (!isProgramDefinition(value)) throw new Error("PAM TypeScript program modules must default-export defineProgram(...) output");
  return defineProgram(value as any);
}
