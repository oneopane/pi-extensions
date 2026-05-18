export type { SchemaFormOptions } from "../../../improvement-kit/src/forms/types";
export { jsonSkeletonFromSchema, schemaFormUsesFallback } from "../../../improvement-kit/src/forms/schemaForm";
import { collectSchemaInput as collectImprovementKitSchemaInput } from "../../../improvement-kit/src/forms/collect";
import type { SchemaFormOptions } from "../../../improvement-kit/src/forms/types";

export async function collectSchemaInput(ctx: unknown, options: SchemaFormOptions): Promise<unknown | undefined> {
  if (options.initial !== undefined) return options.initial;
  const result = await collectImprovementKitSchemaInput(ctx, options);
  if (result.status === "submitted") return result.value;
  if (result.status === "cancelled") return undefined;
  const issueText = result.issues.map(issue => `${issue.path}: ${issue.message}`).join("; ");
  throw new Error(`Invalid schema input: ${issueText}`);
}
