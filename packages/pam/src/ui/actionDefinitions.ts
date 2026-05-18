import type { PamObjectRef, PamObjectType } from "../core/objects";
import type { ServiceContext } from "../services/context";
import type { JsonSchema } from "../sdk/schema";

export interface PamUiActionDefinition {
  id: string;
  label: string;
  description?: string;
  refTypes?: PamObjectType[];
  inputSchema?: JsonSchema;
  confirm?: boolean | { title: string; message: string; risk?: "safe" | "review" | "dangerous" };
  run(args: { ctx: unknown; serviceCtx: ServiceContext; ref?: PamObjectRef; input?: unknown }): Promise<unknown>;
}

export function basePamUiActions(): PamUiActionDefinition[] {
  return [
    { id: "run-agent", label: "Run agent", description: "Open the guided typed-agent run wizard.", inputSchema: { type: "object", properties: { agent: { type: "string" } } }, async run() { return { command: "/pam run <agent>" }; } },
    { id: "run-program", label: "Run program", description: "Open the guided program run wizard.", inputSchema: { type: "object", properties: { program: { type: "string" }, path: { type: "string" } } }, async run() { return { command: "/pam run program <id|--path>" }; } },
    { id: "resume", label: "Resume conversation", description: "Resume a stored normal Pi session.", refTypes: ["invocation", "agentSessionBinding", "programRun"], inputSchema: { type: "object", required: ["message"], properties: { message: { type: "string" } } }, confirm: { title: "Resume PAM conversation", message: "Send a follow-up into the selected stored session?", risk: "review" }, async run() { return { command: "/pam resume <ref> <message>" }; } },
    { id: "monitor", label: "Monitor object", refTypes: ["run", "invocation", "programRun", "agentSessionBinding"], async run({ ref }) { return { command: ref ? `/pam monitor ${ref.type}:${ref.id}` : "/pam monitor" }; } },
    { id: "inspect", label: "Inspect/open object", async run({ ref }) { return { command: ref ? `/pam open ${ref.type}:${ref.id}` : "/pam open <ref>" }; } },
    { id: "replay-manifest", label: "Replay manifest", refTypes: ["manifest"], confirm: { title: "Replay manifest", message: "Replay may repeat side effects. Continue?", risk: "review" }, async run({ ref }) { return { command: ref ? `/pam replay ${ref.id}` : "/pam replay <manifest>" }; } },
    { id: "approve-revision", label: "Approve revision", refTypes: ["revision"], confirm: { title: "Approve revision", message: "Approve and activate this draft?", risk: "review" }, async run({ ref }) { return { command: ref ? `/pam approve ${ref.id}` : "/pam approve <revision>" }; } },
    { id: "explain-policy", label: "Explain policy", async run({ ref }) { return { command: ref ? `/pam policy explain ${ref.type}:${ref.id}` : "/pam policy explain <ref>" }; } },
    { id: "artifact-excerpt", label: "Artifact excerpt", refTypes: ["artifact"], inputSchema: { type: "object", properties: { maxBytes: { type: "integer", default: 4096 } } }, async run({ ref, input }) { return { command: ref ? `/pam artifact excerpt --id ${ref.id} --max-bytes ${(input as any)?.maxBytes ?? 4096}` : "/pam artifact excerpt --path <path>" }; } }
  ];
}
