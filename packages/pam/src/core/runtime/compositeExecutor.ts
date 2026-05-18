import type { AgentDefinition } from "../../sdk/types";
import type { InvocationExecutionResult, Json } from "../../types";
import { toJsonSchema } from "../../sdk/schema";
import { normalizeStructuredOutputPayload } from "../../structuredOutput";

function asJson(value: unknown): Json { return JSON.parse(JSON.stringify(value ?? null)); }

export interface CompositeExecutorRequest {
  definition: Extract<AgentDefinition, { __pamDefinition: "compositeAgent" }>;
  input: unknown;
  flow: unknown;
  invocationId: string;
  agentId: string;
}

export async function runCompositeExecutor(request: CompositeExecutorRequest): Promise<InvocationExecutionResult> {
  try {
    const rawOutput = await request.definition.run({ input: request.input, flow: request.flow, invocationId: request.invocationId, agentId: request.agentId });
    const structuredOutput = normalizeStructuredOutputPayload({ outputSchema: toJsonSchema(request.definition.output), required: true, maxRepairAttempts: 0 }, rawOutput);
    if (structuredOutput.status === "succeeded") return { status: "succeeded", output: structuredOutput.output, structuredOutput };
    return { status: "failed", error: structuredOutput.validationErrors?.join("; ") || "Composite output invalid", structuredOutput: { ...structuredOutput, rawFinalToolPayload: structuredOutput.rawFinalToolPayload ?? asJson(rawOutput) } };
  } catch (error) {
    return { status: "failed", error: error instanceof Error ? error.message : String(error) };
  }
}
