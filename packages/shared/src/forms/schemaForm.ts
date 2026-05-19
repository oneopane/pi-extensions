import { isZodLikeSchema, zodSchemaUsesJsonFallback, zodSkeletonFromSchema } from "./zodCompat";

export function jsonSkeletonFromSchema(schema: unknown): unknown {
  return isZodLikeSchema(schema) ? zodSkeletonFromSchema(schema) : {};
}

/**
 * Returns whether a Zod schema needs JSON rendering fallback because it cannot
 * be represented by generated fields. This is a rendering concern only; all
 * validation still goes through Zod.
 */
export function schemaFormUsesFallback(schema: unknown): boolean {
  return zodSchemaUsesJsonFallback(schema);
}

export function parseJsonInput(text: string): unknown {
  try { return JSON.parse(text); }
  catch (error) { throw new Error(`Invalid JSON input: ${error instanceof Error ? error.message : String(error)}`); }
}
