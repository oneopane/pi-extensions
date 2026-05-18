import { RuntimeRepo } from "../core/storage/runtimeRepo";
import type { PamObjectAction, PamObjectProjection } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import type { ServiceContext } from "./context";
import { executionLogForContext } from "./context";
import { approveAgentRevisionService } from "./agentEvolution";
import { auditRunService } from "./audits";
import { replayManifestService } from "./manifests";
import { derivePamObjectActions, inspectPamObject } from "./projections";
import { policyTraceService } from "./policyTrace";
import { DurableRuntimeControlService, buildDurableExecutionIndex } from "../kernel";

const AUDITED_ACTIONS = new Set<PamObjectAction["kind"]>(["replay", "retry", "rerun", "approve", "audit", "acknowledge", "resolve-attention", "checkpoint-program-run", "pause-program-run", "resume-program-run", "cancel-program-run", "cancel-node-run"]);

export async function deriveActionsForObject(ctx: ServiceContext, ref: PamObjectAction["target"]): Promise<PamObjectAction[]> {
  return derivePamObjectActions(ctx, ref);
}

export async function executePamObjectAction(
  ctx: ServiceContext,
  action: PamObjectAction,
  options: Record<string, unknown> = {}
): Promise<PamObjectProjection | { ok: true; message: string; ref?: PamObjectAction["target"] }> {
  if (!action.enabled) throw new Error(action.reasonDisabled ?? `Action is disabled: ${action.label}`);
  const actionLog = executionLogForContext(ctx);
  const auditAction = async (status: "requested" | "completed" | "failed", error?: unknown) => {
    if (!AUDITED_ACTIONS.has(action.kind)) return;
    await actionLog.append(`pam.action.${status}`, { actionId: action.actionId, actionKind: action.kind, label: action.label, targetRef: formatPamObjectRef(action.target), error: error instanceof Error ? error.message : error ? String(error) : undefined, metadata: action.metadata as any }, { causality: action.target.type === "programRun" ? { programRunId: action.target.id } : action.target.type === "nodeRun" ? { nodeRunId: action.target.id } : undefined });
  };
  await auditAction("requested");
  try {

  if (action.kind === "inspect" || action.kind === "open-timeline" || action.kind === "open-lineage" || action.kind === "open-topology" || action.kind === "open-artifact" || action.kind === "show-revisions" || action.kind === "open-related-run" || action.kind === "open-failed-node" || action.kind === "inspect-affected-object") {
    return inspectPamObject(ctx, action.target);
  }

  if (action.kind === "run-agent") {
    return { ok: true, message: typeof action.metadata?.command === "string" ? `Use ${action.metadata.command} to run this agent.` : `Use /pam run ${action.target.id} to run this agent.`, ref: action.target };
  }

  if (action.kind === "run-program" || action.kind === "resume-ref" || action.kind === "monitor-ref") {
    const command = typeof action.metadata?.command === "string" ? action.metadata.command : action.kind === "run-program" ? `/pam run program ${action.target.id}` : action.kind === "resume-ref" ? `/pam resume ${formatPamObjectRef(action.target)} <message>` : `/pam monitor ${formatPamObjectRef(action.target)}`;
    return { ok: true, message: `Use ${command}.`, ref: action.target };
  }

  if (action.kind === "open-source") {
    const sourcePath = action.metadata?.sourcePath;
    return { ok: true, message: typeof sourcePath === "string" ? `Source path: ${sourcePath}` : "No source path recorded", ref: action.target };
  }

  if (action.kind === "validate-schema") {
    return { ok: true, message: "Schema validation is available through /pam schema validate --artifact <path>; object action is metadata-only in this MVP.", ref: action.target };
  }

  if (action.kind === "open-manifest") return inspectPamObject(ctx, action.target);

  if (action.kind === "replay") {
    if (action.target.type !== "manifest") throw new Error("Replay action requires a manifest target");
    const result = await replayManifestService(ctx, action.target.id);
    await auditAction("completed");
    return inspectPamObject(ctx, { type: "run", id: result.runId });
  }

  if (action.kind === "retry") {
    if (action.target.type !== "invocation") throw new Error("Retry action requires an invocation target");
    const result = await replayManifestService(ctx, action.target.id);
    await auditAction("completed");
    return inspectPamObject(ctx, { type: "run", id: result.runId });
  }

  if (action.kind === "rerun") {
    const manifestId = typeof options.manifestId === "string" ? options.manifestId : typeof action.metadata?.manifestId === "string" ? action.metadata.manifestId : undefined;
    if (!manifestId) throw new Error("Rerun action requires replayable manifest metadata");
    const result = await replayManifestService(ctx, manifestId);
    await auditAction("completed");
    return inspectPamObject(ctx, { type: "run", id: result.runId });
  }

  if (action.kind === "approve") {
    if (action.target.type !== "revision") throw new Error("Approve action requires a revision target");
    const revision = await approveAgentRevisionService(ctx, action.target.id);
    await auditAction("completed");
    return inspectPamObject(ctx, { type: "revision", id: revision.revisionId });
  }

  if (action.kind === "audit") {
    if (action.target.type !== "run") return { ok: true, message: action.reasonDisabled ?? `Audit is not implemented for ${action.target.type}`, ref: action.target };
    const result = await auditRunService(ctx, action.target.id, String(options.outDir ?? "docs/plans/persistent-agent-mesh-audit-learning/artifacts"));
    await auditAction("completed");
    return { ok: true, message: `Run audit generated: ${result.path}`, ref: action.target };
  }

  if (action.kind === "diff") {
    return { ok: true, message: action.reasonDisabled ?? "Diff requires a comparison target and is deferred to the UI selection flow", ref: action.target };
  }

  if (action.kind === "acknowledge" || action.kind === "resolve-attention") {
    if (action.target.type !== "attentionItem") throw new Error(`${action.kind} requires an attention item target`);
    const repo = new RuntimeRepo(ctx.store);
    const at = new Date().toISOString();
    await ctx.store.update(`attention.${action.kind}`, state => {
      const item = state.attentionItems?.[action.target.id];
      if (!item) throw new Error(`Unknown attention item: ${action.target.id}`);
      if (action.kind === "acknowledge") {
        item.status = "acknowledged";
        item.acknowledgedAt = at;
        item.acknowledgedBy = String(options.operator ?? "operator");
        if (typeof options.sessionPath === "string") item.acknowledgedInSessionPath = options.sessionPath;
      } else {
        item.status = "resolved";
        item.resolvedAt = at;
        item.resolvedBy = String(options.operator ?? "operator");
        if (typeof options.sessionPath === "string") item.resolvedInSessionPath = options.sessionPath;
      }
      item.updatedAt = at;
    });
    await actionLog.append(action.kind === "acknowledge" ? "pam.attention.acknowledged" : "pam.attention.resolved", { attentionItemId: action.target.id, targetRef: formatPamObjectRef(action.target), operator: String(options.operator ?? "operator"), sessionPath: typeof options.sessionPath === "string" ? options.sessionPath : undefined }, {});
    await auditAction("completed");
    void repo;
    return inspectPamObject(ctx, action.target);
  }

  if (action.kind === "open-session") {
    const sessionPath = action.metadata?.sessionPath;
    return { ok: true, message: typeof sessionPath === "string" ? `Session path: ${sessionPath}` : "No session path recorded", ref: action.target };
  }

  if (action.kind === "checkpoint-program-run" || action.kind === "pause-program-run" || action.kind === "resume-program-run" || action.kind === "cancel-program-run" || action.kind === "cancel-node-run") {
    const log = executionLogForContext(ctx);
    const control = new DurableRuntimeControlService(log);
    const reason = typeof options.reason === "string" ? options.reason : `object action: ${action.label}`;
    const metadata = Object.fromEntries(Object.entries({ operator: typeof options.operator === "string" ? options.operator : undefined, sessionPath: typeof options.sessionPath === "string" ? options.sessionPath : undefined }).filter(([, value]) => value !== undefined));
    if (action.kind === "checkpoint-program-run") {
      if (action.target.type !== "programRun") throw new Error("Checkpoint action requires a ProgramRun target");
      await control.checkpoint(action.target.id, { label: typeof options.label === "string" ? options.label : "operator checkpoint", metadata: metadata as any });
      await auditAction("completed");
      return inspectPamObject(ctx, action.target);
    }
    if (action.kind === "pause-program-run") {
      if (action.target.type !== "programRun") throw new Error("Pause action requires a ProgramRun target");
      await control.pauseProgramRun(action.target.id, { reason, metadata: metadata as any });
      await auditAction("completed");
      return inspectPamObject(ctx, action.target);
    }
    if (action.kind === "resume-program-run") {
      if (action.target.type !== "programRun") throw new Error("Resume action requires a ProgramRun target");
      await control.resumeProgramRunFromCheckpoint(action.target.id, { reason, metadata: { ...metadata, resumeSemantics: "control-state-only", continuesExecution: false } as any });
      await auditAction("completed");
      return inspectPamObject(ctx, action.target);
    }
    if (action.kind === "cancel-program-run") {
      if (action.target.type !== "programRun") throw new Error("Cancel action requires a ProgramRun target");
      await control.cancelProgramRun(action.target.id, { reason, metadata: metadata as any });
      await auditAction("completed");
      return inspectPamObject(ctx, action.target);
    }
    if (action.target.type !== "nodeRun") throw new Error("Cancel node action requires a NodeRun target");
    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    const node = index.nodeRunsById.get(action.target.id);
    if (!node) throw new Error(`Unknown NodeRun: ${action.target.id}`);
    await control.cancelNodeRun(node.programRunId, node.nodeRunId, { reason, metadata: metadata as any });
    await auditAction("completed");
    return inspectPamObject(ctx, action.target);
  }

  if (action.kind === "explain-policy") {
    const trace = await policyTraceService(ctx, action.target);
    return { ok: true, message: `Policy trace for ${action.target.type}:${action.target.id}: ${trace.policyId ?? "unknown policy"}; gates=${trace.matchedGateDecisions.length}; manifests=${trace.manifestSnapshots.length}`, ref: action.target };
  }

  throw new Error(`Action execution is not implemented yet: ${action.kind}`);
  } catch (error) {
    await auditAction("failed", error);
    throw error;
  }
}
