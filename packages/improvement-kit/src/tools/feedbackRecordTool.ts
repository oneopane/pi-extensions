import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createRequire } from "node:module";
import type { ImprovementKitApi } from "@oneopane/shared/improvement";
import type { FeedbackKind, FeedbackSeverity } from "@oneopane/shared/improvement";
import { feedbackRecordSummary } from "./renderers";

const require = createRequire(import.meta.url);

const fallbackType = {
  String: (options: Record<string, unknown> = {}) => ({ type: "string", ...options }),
  Literal: (value: string) => ({ const: value }),
  Union: (anyOf: unknown[]) => ({ anyOf }),
  Optional: (schema: unknown) => schema && typeof schema === "object" ? { ...(schema as Record<string, unknown>), __optional: true } : schema,
  Array: (items: unknown) => ({ type: "array", items }),
  Object: (properties: Record<string, unknown>, options: Record<string, unknown> = {}) => ({ type: "object", properties: stripOptionalMarkers(properties), required: requiredKeys(properties), ...options })
};

const Type = loadTypeBox() ?? fallbackType;

function loadTypeBox(): typeof fallbackType | undefined {
  try {
    return require("typebox").Type as typeof fallbackType;
  } catch {
    return undefined;
  }
}

export const FeedbackRecordToolParams = Type.Object({
  domain: Type.Optional(Type.String({ description: "Feedback domain id. Defaults to general." })),
  category: Type.Optional(Type.String({ description: "Domain category id." })),
  kind: Type.Optional(Type.Union([Type.Literal("note"), Type.Literal("decision"), Type.Literal("issue"), Type.Literal("annotation"), Type.Literal("protocol"), Type.Literal("question")])),
  title: Type.Optional(Type.String()),
  text: Type.String({ description: "Feedback text/body to record." }),
  reason: Type.Optional(Type.String({ description: "Reasoning or rationale, appended to the recorded body." })),
  severity: Type.Optional(Type.Union([Type.Literal("info"), Type.Literal("warn"), Type.Literal("error"), Type.Literal("critical")])),
  target: Type.Optional(Type.Object({ type: Type.String(), id: Type.String() }, { additionalProperties: false })),
  labels: Type.Optional(Type.Array(Type.String())),
  evidence: Type.Optional(Type.Array(Type.String())),
  sessionPath: Type.Optional(Type.String())
}, { additionalProperties: false });

function requiredKeys(properties: Record<string, unknown>): string[] {
  return Object.entries(properties).filter(([, schema]) => !(schema && typeof schema === "object" && (schema as any).__optional)).map(([key]) => key);
}

function stripOptionalMarkers(properties: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(properties).map(([key, schema]) => {
    if (!schema || typeof schema !== "object" || !("__optional" in schema)) return [key, schema];
    const { __optional: _unused, ...rest } = schema as Record<string, unknown>;
    return [key, rest];
  }));
}

export function registerFeedbackRecordTool(pi: ExtensionAPI, kit: ImprovementKitApi): void {
  pi.registerTool({
    name: "feedback_record",
    label: "Record Feedback",
    description: "Record durable generic feedback, decisions, annotations, protocol notes, or questions in Improvement Kit.",
    promptSnippet: "Record durable generic feedback/decisions/annotations in Improvement Kit",
    promptGuidelines: [
      "Use feedback_record when the user asks to capture feedback, a durable note, a decision, an annotation, or protocol/design improvement outside a PAM-specific command.",
      "feedback_record records feedback only; it must not be used to mutate files or approve improvement proposals."
    ],
    parameters: FeedbackRecordToolParams as any,
    async execute(_toolCallId: string, params: any) {
      const body = params.reason ? `${params.text}\n\nReason:\n${params.reason}` : params.text;
      const record = await kit.feedback.record({
        domain: params.domain,
        category: params.category,
        kind: params.kind as FeedbackKind | undefined,
        title: params.title,
        body,
        severity: params.severity as FeedbackSeverity | undefined,
        target: params.target,
        labels: params.labels,
        evidence: params.evidence as any,
        sessionPath: params.sessionPath,
        source: { type: "model", id: "feedback_record" }
      });
      const summary = feedbackRecordSummary(record);
      return {
        content: [{ type: "text", text: summary }],
        details: { feedbackId: record.id, record }
      };
    }
  } as any);
}
