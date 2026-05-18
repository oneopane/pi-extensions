import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "typebox";
import { defineAgent, defineCompositeAgent, definePolicy, definePrompt, getBuiltinPolicy, normalizeSchema, prompt, renderPromptFragment, validateDefaultExport, z } from "../src/sdk";
import { MeshStore } from "../src/store";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { compileEffectivePolicy } from "../src/core/policy/compiler";

describe("typed SDK definitions", () => {
  test("defineAgent normalizes z-style schemas and validates defaults", async () => {
    const agent = defineAgent({
      id: "repo-summarizer",
      description: "Summarizes repository structure.",
      input: z.object({ task: z.string(), focus: z.optional(z.string()) }),
      output: z.object({ summary: z.string(), importantFiles: z.array(z.string()) }),
      defaults: { policy: "read-only", model: "default", thinkingLevel: "off" },
      system: prompt.compose([prompt.text("You are precise."), prompt.ref("evidence-discipline")]),
      task: ctx => `Task: ${(ctx.input as any).task}`
    });

    expect(agent.__pamDefinition).toBe("agent");
    expect(agent.input.parse({ task: "explain" })).toEqual({ task: "explain" });
    expect(agent.input.safeParse({ focus: "missing task" }).ok).toBe(false);
    expect(agent.input.jsonSchema).toEqual({
      type: "object",
      properties: { task: { type: "string" }, focus: { type: "string" } },
      required: ["task"],
      additionalProperties: false
    });
    expect(await agent.task({ input: { task: "explain" } })).toBe("Task: explain");
  });

  test("defineCompositeAgent creates first-class typed composite definitions", async () => {
    const composite = defineCompositeAgent({
      id: "implement-with-review",
      description: "Runs an implementation/review flow.",
      input: z.object({ task: z.string() }),
      output: z.object({ approved: z.boolean(), attempts: z.number() }),
      async run(ctx) { return { approved: Boolean((ctx.input as any).task), attempts: 1 }; }
    });

    expect(composite.__pamDefinition).toBe("compositeAgent");
    expect(await composite.run({ input: { task: "do it" }, flow: {} })).toEqual({ approved: true, attempts: 1 });
    expect(composite.output.safeParse({ approved: true, attempts: "one" }).ok).toBe(false);
  });

  test("JSON Schema and TypeBox schemas normalize for validation", () => {
    const typeboxSchema = normalizeSchema<{ name: string; count?: number }>(Type.Object({ name: Type.String(), count: Type.Optional(Type.Number()) }));
    expect(typeboxSchema.safeParse({ name: "pam", count: 2 }).ok).toBe(true);
    expect(typeboxSchema.safeParse({ count: 2 }).issues[0]?.path).toBe("$.name");

    const jsonSchema = normalizeSchema<string>({ type: "string" });
    expect(jsonSchema.parse("ok")).toBe("ok");
    expect(jsonSchema.safeParse(42).ok).toBe(false);
  });

  test("prompt primitives render without generated prompt fragments", async () => {
    const base = definePrompt({ id: "repo-style", tags: ["style"], content: "Prefer focused modules." });
    const refs = new Map([[base.id, base]]);
    const rendered = await renderPromptFragment(prompt.compose([
      prompt.text("Intro"),
      prompt.ref("repo-style"),
      prompt.template(ctx => `Task: ${(ctx.input as any).task}`),
      prompt.when(ctx => Boolean((ctx.input as any).include), prompt.text("Included"))
    ]), { input: { task: "build", include: true } }, refs);

    expect(rendered).toContain("Intro");
    expect(rendered).toContain("Prefer focused modules.");
    expect(rendered).toContain("Task: build");
    expect((prompt as any).generate).toBeUndefined();
  });

  test("policies and default export validation reject untyped modules", () => {
    const policy = definePolicy({ id: "cheap-read-only", tools: { allow: ["read", "grep"], deny: ["bash"] } });
    expect(validateDefaultExport(policy).__pamDefinition).toBe("policy");
    expect(getBuiltinPolicy("read-only")?.tools?.allow).toContain("read");
    expect(() => validateDefaultExport({ id: "markdown-like", content: "# Agent" })).toThrow(/default-export/);
    expect(() => defineAgent({ id: "bad id with spaces", description: "bad", input: z.any(), output: z.any(), task: () => "" })).toThrow(/id/);
  });

  test("builtin policies compile to explicit EffectivePolicy enforcement metadata", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-typed-sdk-policy-"));
    const store = new MeshStore(join(root, "store"), root);
    const agent = await new RuntimeRepo(store).ensureAgentRecord({ agentId: "sdk-policy-agent", role: "test" });
    const effective = await compileEffectivePolicy(store, { agent: "sdk-policy-agent", task: "inspect", policy: "repo-edit" }, agent);
    expect(effective.policyId).toBe("repo-edit");
    expect(effective.availableTools).toEqual(["edit", "find", "grep", "ls", "read", "write"]);
    expect(effective.enforcedTools.readOnly).toBe(false);
    expect((effective.manifestSnapshot as any).declared.policyDefinition.__pamDefinition).toBe("policy");
  });
});
