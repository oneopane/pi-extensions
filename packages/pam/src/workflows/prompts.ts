import { listTypedRegistryAgentsService, listTypedRegistryPoliciesService, type ServiceContext } from "../services";

export async function buildNaturalWorkflowCompilerPrompt(ctx: ServiceContext, spec: string): Promise<string> {
  const [agents, policies] = await Promise.all([listTypedRegistryAgentsService(ctx), listTypedRegistryPoliciesService(ctx)]);
  const agentLines = agents.map((a: any) => `- ${a.id} (${a.kind}): ${a.description}\n  input=${JSON.stringify(a.inputSchema ?? {}).slice(0, 600)}\n  output=${JSON.stringify(a.outputSchema ?? {}).slice(0, 600)}\n  policy=${a.defaults?.policy ?? "default"}`);
  const policyLines = policies.map((p: any) => `- ${p.id}: ${p.description ?? p.sourcePath ?? "policy"}`);
  return [
    "Convert the user's natural-language orchestration request into TypeScript only.",
    "Return exactly one TypeScript source file. Do not include markdown fences or explanation.",
    "The source must be: export default async function run(ctx) { ... }",
    "Allowed API: ctx.input, ctx.flow.call, ctx.flow.spawn, ctx.flow.await, ctx.flow.parallel, ctx.flow.chain, ctx.flow.loop, ctx.flow.send.",
    "Do not import modules. Do not use eval, Function, process, require, filesystem, network, Node globals, or while loops.",
    "Keep orchestration authority in the parent workflow. Use one writer by default. Prefer parallel only for read/review/validation work.",
    "Use ctx.flow.loop for bounded loops and clear stop conditions. Use ctx.flow.parallel for independent fan-out. Use file-only/artifact references in agent inputs when large outputs are expected.",
    "Available PAM agents:",
    agentLines.join("\n") || "(none)",
    "Available policies:",
    policyLines.join("\n") || "(none)",
    "User request:",
    spec
  ].join("\n\n");
}
