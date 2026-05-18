import { id } from "../store";
import { RuntimeRepo } from "../core/storage/runtimeRepo";
import { createPamImprovementKitForServices } from "../integrations/improvementKit";
import type { ServiceContext } from "./context";
import type { FeedbackSeverity } from "../../../improvement-kit/src/types";

export type PamAnnotationClassification = "GAP" | "FIX" | "learning" | "note";

export async function linkArtifactService(ctx: ServiceContext, request: { artifactId?: string; path: string; artifactType?: string; mimeType?: string }) { return new RuntimeRepo(ctx.store).linkArtifact({ artifactId: request.artifactId ?? id("artifact"), path: request.path, artifactType: request.artifactType, mimeType: request.mimeType }); }
export async function readArtifactExcerptService(ctx: ServiceContext, request: { artifactId?: string; path?: string; maxBytes?: number; verifySha256?: string }) { return new RuntimeRepo(ctx.store).readArtifactExcerpt(request); }
export async function addAttachmentService(ctx: ServiceContext, request: { path: string; attachmentId?: string; mimeType?: string; maxBytes?: number }) { return new RuntimeRepo(ctx.store).addAttachment(request); }
export async function annotateService(_ctx: ServiceContext, request: { note: string; labels: string[]; severity?: FeedbackSeverity; runId?: string; taskId?: string; agentId?: string; sessionPath?: string; artifactIds?: string[]; classification?: PamAnnotationClassification }) {
  const severities = new Set(["info", "warn", "error", "critical"]);
  const classifications = new Set(["GAP", "FIX", "learning", "note"]);
  const severity = request.severity ?? "info";
  if (!severities.has(severity)) throw new Error(`Invalid annotation severity: ${severity}`);
  if (request.classification && !classifications.has(request.classification)) throw new Error(`Invalid annotation classification: ${request.classification}`);
  const target = request.runId ? { type: "run", id: request.runId } : request.taskId ? { type: "task", id: request.taskId } : request.agentId ? { type: "agent", id: request.agentId } : request.sessionPath ? { type: "session", id: request.sessionPath } : undefined;
  return createPamImprovementKitForServices().feedback.record({
    domain: "pam",
    category: "annotation",
    kind: "annotation",
    title: request.classification ?? "note",
    body: request.note,
    severity,
    labels: request.labels,
    target,
    evidence: (request.artifactIds ?? []).map(ref => ({ kind: "artifact", ref })),
    payload: { classification: request.classification ?? "note", links: { runId: request.runId, taskId: request.taskId, agentId: request.agentId, sessionPath: request.sessionPath, artifactIds: request.artifactIds ?? [] } },
    sessionPath: request.sessionPath,
    source: { type: "user", id: "pam-compat-annotate" }
  });
}
