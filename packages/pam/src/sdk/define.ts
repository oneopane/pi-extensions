import { normalizeSchema } from "./schema";
import type { CompositeAgentDefinition, ModelBackedAgentDefinition, PamDefinition, PolicyDefinition, PromptDefinition } from "./types";

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/;

function isObject(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function assertId(id: unknown, kind: string): asserts id is string {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new Error(`${kind}.id must be a non-empty stable identifier`);
}
function assertText(value: unknown, field: string): asserts value is string { if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`); }
function assertStringArray(value: unknown, field: string): asserts value is string[] { if (!Array.isArray(value) || value.some(item => typeof item !== "string")) throw new Error(`${field} must be a string array`); }

export function defineAgent<TInput, TOutput>(definition: Omit<ModelBackedAgentDefinition<TInput, TOutput>, "__pamDefinition" | "input" | "output"> & { input: unknown; output: unknown }): ModelBackedAgentDefinition<TInput, TOutput> {
  assertId(definition.id, "agent");
  assertText(definition.description, "agent.description");
  if (typeof definition.task !== "function") throw new Error("agent.task must be a function");
  return { ...definition, __pamDefinition: "agent", input: normalizeSchema<TInput>(definition.input), output: normalizeSchema<TOutput>(definition.output) };
}

export function defineCompositeAgent<TInput, TOutput>(definition: Omit<CompositeAgentDefinition<TInput, TOutput>, "__pamDefinition" | "input" | "output"> & { input: unknown; output: unknown }): CompositeAgentDefinition<TInput, TOutput> {
  assertId(definition.id, "compositeAgent");
  assertText(definition.description, "compositeAgent.description");
  if (typeof definition.run !== "function") throw new Error("compositeAgent.run must be a function");
  return { ...definition, __pamDefinition: "compositeAgent", input: normalizeSchema<TInput>(definition.input), output: normalizeSchema<TOutput>(definition.output) };
}

export function definePolicy(definition: Omit<PolicyDefinition, "__pamDefinition">): PolicyDefinition {
  assertId(definition.id, "policy");
  if (definition.description !== undefined && typeof definition.description !== "string") throw new Error("policy.description must be a string");
  if (definition.tools?.allow !== undefined) assertStringArray(definition.tools.allow, "policy.tools.allow");
  if (definition.tools?.deny !== undefined) assertStringArray(definition.tools.deny, "policy.tools.deny");
  if (definition.filesystem?.readRoots !== undefined) assertStringArray(definition.filesystem.readRoots, "policy.filesystem.readRoots");
  if (definition.filesystem?.writeRoots !== undefined) assertStringArray(definition.filesystem.writeRoots, "policy.filesystem.writeRoots");
  if (definition.filesystem?.denyGlobs !== undefined) assertStringArray(definition.filesystem.denyGlobs, "policy.filesystem.denyGlobs");
  if (definition.orchestration?.allowedAgents !== undefined) assertStringArray(definition.orchestration.allowedAgents, "policy.orchestration.allowedAgents");
  return { ...definition, __pamDefinition: "policy" };
}

export function definePrompt(definition: Omit<PromptDefinition, "__pamDefinition">): PromptDefinition {
  assertId(definition.id, "prompt");
  if (definition.description !== undefined && typeof definition.description !== "string") throw new Error("prompt.description must be a string");
  if (definition.tags !== undefined) assertStringArray(definition.tags, "prompt.tags");
  if (typeof definition.content !== "string" && !isObject(definition.content)) throw new Error("prompt.content must be a string or prompt fragment");
  return { ...definition, __pamDefinition: "prompt" };
}

export function isPamDefinition(value: unknown): value is PamDefinition {
  return isObject(value) && ["agent", "compositeAgent", "policy", "prompt"].includes(String(value.__pamDefinition));
}

export function validateDefaultExport(value: unknown): PamDefinition {
  if (!isPamDefinition(value)) throw new Error("PAM TypeScript modules must default-export defineAgent, defineCompositeAgent, definePolicy, or definePrompt output");
  if (value.__pamDefinition === "agent") return defineAgent(value as any);
  if (value.__pamDefinition === "compositeAgent") return defineCompositeAgent(value as any);
  if (value.__pamDefinition === "policy") return definePolicy(value as any);
  return definePrompt(value as any);
}

export function definitionKind(value: PamDefinition): PamDefinition["__pamDefinition"] { return value.__pamDefinition; }
