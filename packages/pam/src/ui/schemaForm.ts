export type { SchemaFormOptions } from "@oneopane/shared/forms";
export { jsonSkeletonFromSchema, schemaFormUsesFallback } from "@oneopane/shared/forms";
import { collectSchemaInput as collectImprovementKitSchemaInput } from "@oneopane/shared/forms";
import type { SchemaFormOptions } from "@oneopane/shared/forms";

export async function collectSchemaInput(ctx: unknown, options: SchemaFormOptions): Promise<unknown | undefined> {
  if (options.initial !== undefined) return options.initial;
  const result = await collectImprovementKitSchemaInput(ctx, options);
  if (result.status === "submitted") return result.value;
  if (result.status === "cancelled") return undefined;
  const issueText = result.issues.map(issue => `${issue.path}: ${issue.message}`).join("; ");
  throw new Error(`Invalid schema input: ${issueText}`);
}
