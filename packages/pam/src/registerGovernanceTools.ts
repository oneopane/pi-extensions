import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { createPamImprovementKitForServices } from "./integrations/improvementKit";
import { withPamToolServiceContext } from "./registerSupport";
import { pamToolRenderers } from "./ui/renderers";

export function registerGovernanceTools(pi: ExtensionAPI): void {
  const registerPamTool = (tool: any) => {
    const execute = typeof tool.execute === "function" ? async (...args: any[]) => withPamToolServiceContext(args[4], () => tool.execute(...args)) : tool.execute;
    pi.registerTool({ ...pamToolRenderers({ name: tool.name, label: tool.label ?? tool.name }), ...tool, execute });
  };
  registerPamTool({
    name: "pam_record_insight",
    label: "PAM Record Insight",
    description: "Compatibility wrapper around Improvement Kit feedback recording for Persistent Agent Mesh notes, decisions, protocol discussions, or feedback annotations.",
    parameters: Type.Object({ kind: Type.Union([Type.Literal("note"), Type.Literal("decision"), Type.Literal("protocol"), Type.Literal("annotation")]), topic: Type.Optional(Type.String()), text: Type.String({ description: "The distilled insight, note, decision, or protocol issue." }), reason: Type.Optional(Type.String({ description: "Reasoning behind a decision or proposed improvement." })), evidence: Type.Optional(Type.Array(Type.String())), sessionPath: Type.Optional(Type.String()), severity: Type.Optional(Type.Union([Type.Literal("info"), Type.Literal("warn"), Type.Literal("error"), Type.Literal("critical")])) }),
    async execute(_toolCallId, params) {
      const kit = createPamImprovementKitForServices();
      const body = params.kind === "decision" && params.reason ? `${params.text}\n\nReason:\n${params.reason}` : params.text;
      const record = await kit.feedback.record({
        domain: "pam",
        category: params.kind === "protocol" ? "protocol" : params.kind === "annotation" ? "annotation" : params.kind,
        kind: params.kind,
        title: params.topic,
        body,
        severity: params.severity,
        evidence: params.evidence as any,
        sessionPath: params.sessionPath,
        source: { type: "model", id: "pam_record_insight" }
      });
      return { content: [{ type: "text", text: `Recorded PAM ${params.kind} feedback: ${record.id}` }], details: { record, compatibility: "ImprovementKit feedback record; annotation kind does not create a PAM AnnotationRecord." } };
    },
    promptSnippet: "Record Persistent Agent Mesh self-improvement insights, decisions, protocol notes, and evidence.",
    promptGuidelines: ["Use pam_record_insight when the user gives freeform Persistent Agent Mesh feedback and wants it turned into durable notes, decisions, annotations, or protocol-improvement records.", "pam_record_insight records an Improvement Kit feedback record in domain=pam; it does not mutate PAM runtime state or create a MeshStore AnnotationRecord."]
  });
}
