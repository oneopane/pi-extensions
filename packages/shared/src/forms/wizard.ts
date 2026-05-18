import { collectSchemaInput } from "./collect";
import type { WizardOptions, WizardResult } from "./types";

export async function runWizard<TStepIds extends string>(ctx: unknown, options: WizardOptions<TStepIds>): Promise<WizardResult<TStepIds>> {
  const value = {} as Record<TStepIds, unknown>;
  for (const step of options.steps) {
    const result = await collectSchemaInput(ctx, step);
    if (result.status !== "submitted") return result as WizardResult<TStepIds>;
    value[step.id] = result.value;
  }
  return { status: "submitted", value };
}
