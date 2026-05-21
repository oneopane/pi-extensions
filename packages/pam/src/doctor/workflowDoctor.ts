import type { ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function workflowDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const items: PamDoctorItem[] = [
    item("workflow.validator", "ok", "TypeScript workflow validator", "Static workflow validation is registered and available."),
    item("workflow.runner", "ok", "Ephemeral workflow runner", "Validated TypeScript workflows execute through the constrained PAM flow context.")
  ];
  const state = await ctx.store.load();
  const revisions = Object.values(state.typedAgentRevisions ?? {});
  const generated = revisions.filter((revision: any) => revision.labels?.includes?.("generated-workflow") || revision.definitionKind === "compositeAgent");
  const drafts = generated.filter((revision: any) => revision.status === "draft");
  items.push(item("workflow.drafts", drafts.length ? "info" : "ok", "Generated workflow drafts", drafts.length ? `${drafts.length} generated workflow draft(s) require approval before normal execution.` : "No pending generated workflow drafts.", { evidence: drafts.map((revision: any) => ({ revisionId: revision.revisionId, agentId: revision.agentId, status: revision.status })) }));
  const compilerConfigured = Boolean(process.env.PAM_WORKFLOW_COMPILER_RESPONSE || process.env.PAM_WORKFLOW_COMPILER_MODEL);
  items.push(item("workflow.natural-compiler", compilerConfigured ? "ok" : "info", "Natural workflow compiler", compilerConfigured ? "A natural workflow compiler adapter is configured." : "No runtime compiler is configured; natural workflows require a mock/env/model adapter and should fail explicitly instead of passthrough.", { recommendedFix: compilerConfigured ? undefined : "Set PAM_WORKFLOW_COMPILER_MODEL or inject a compiler adapter, then preview the workflow before running." }));
  return items;
}
