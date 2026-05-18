// PAM extracts audit findings, then delegates the generic candidate/proposal
// lifecycle to Improvement Kit. Improvement Kit is the sole source of truth for
// learning candidates/proposals; PAM only emits optional proposal export files
// for CLI/report handoff and does not mirror learning state into MeshStore.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { MeshStore, SCHEMA_VERSION, now } from "./store";
import { RuntimeRepo } from "./core/storage/runtimeRepo";
import { createPamImprovementKitForServices } from "./integrations/improvementKit";
import type { EvidenceRef, ImprovementCandidate, ImprovementProposal, TransitionProposalOptions } from "../../improvement-kit/src/types";

const DEFAULT_OUT = "docs/plans/persistent-agent-mesh-audit-learning/artifacts";
const severityWeight: Record<string, number> = { critical: 100, error: 70, high: 70, warn: 40, medium: 40, info: 10, low: 10 };
type PamLearningTargetType = "prompt" | "skill" | "schema" | "gate" | "runbook";
export interface PamLearningCandidateView { candidateId: string; dedupeKey: string; status: ImprovementCandidate["status"]; owner: "reviewer"; priority: number; frequency: number; severity: string; createdAt: string; updatedAt: string; evidence: EvidenceRef[]; proposal: { targetType: string; summary: string; safeMode: "proposal-only"; mutationAllowedBeforeApproval: false } }
export interface PamLearningProposalView { schemaVersion: string; artifactType: "learningProposal"; artifactId: string; runId: string; producedBy: string; generatedAt: string; repoSnapshot: { workingDirectory: string }; inputs: unknown[]; status: string; nextHandoff: { suggestedAgent: string }; proposalId: string; candidateId: string; lifecycle: ImprovementProposal["lifecycle"]; artifactPath?: string; reviewerGate: ImprovementProposal["reviewerGate"]; proposedChange: ImprovementProposal["proposedChange"]; acceptedAction?: ImprovementProposal["acceptedAction"]; verification: ImprovementProposal["verification"]; rollback: ImprovementProposal["rollback"]; supersedes: string[]; supersededBy: string[] }

function stableId(prefix: string, value: string): string { return `${prefix}-${createHash("sha256").update(value).digest("hex").slice(0, 16)}`; }
function norm(s: unknown): string { return String(s ?? "").toLowerCase().replace(/[a-f0-9-]{16,}/g, "<id>").replace(/\s+/g, " ").trim(); }
function envelope(type: string, artifactId: string, runId: string, cwd: string, inputs: unknown[]) { return { schemaVersion: SCHEMA_VERSION, artifactType: type, artifactId, runId, producedBy: "persistent-agent-mesh", generatedAt: now(), repoSnapshot: { workingDirectory: cwd }, inputs, status: "generated", nextHandoff: { suggestedAgent: "reviewer" } }; }
async function readJson(path: string): Promise<any> { return JSON.parse(await readFile(path, "utf8")); }

function findings(audit: any): any[] {
  const out: any[] = [];
  for (const g of audit.gapCandidates ?? []) out.push({ kind: "gap", id: g.gapId ?? g.id, severity: g.severity ?? (g.blocking ? "error" : "warn"), text: g.message ?? g.recommendation ?? g.gapId ?? JSON.stringify(g), raw: g });
  for (const lc of audit.learningCandidates ?? []) out.push({ kind: "learning", id: lc.learningId ?? lc.candidateId, severity: lc.severity ?? "warn", text: lc.recommendation ?? lc.proposal?.summary ?? JSON.stringify(lc), raw: lc });
  for (const gate of audit.gates ?? []) if (gate.status === "warn" || gate.status === "fail") out.push({ kind: "gate", id: gate.gateId, severity: gate.status === "fail" ? "error" : "warn", text: gate.gateId, raw: gate });
  return out;
}

function targetFrom(text: string): PamLearningTargetType {
  if (/schema/.test(text)) return "schema";
  if (/gate/.test(text)) return "gate";
  if (/runbook|protocol|process/.test(text)) return "runbook";
  if (/skill/.test(text)) return "skill";
  return "prompt";
}

function severityForKit(severity: string): string {
  if (severity === "high") return "error";
  if (severity === "medium") return "warn";
  if (severity === "low") return "info";
  return severity;
}

function evidenceFromFinding(item: any): EvidenceRef {
  if (item.artifactId) return { kind: "artifact", ref: String(item.artifactId), path: item.path, text: item.findingId ?? item.id ? String(item.findingId ?? item.id) : undefined } as EvidenceRef;
  if (item.path) return { kind: "file", path: String(item.path) };
  return { kind: "text", text: JSON.stringify(item.raw ?? item) };
}

export function learningCandidateView(candidate: ImprovementCandidate): PamLearningCandidateView {
  return {
    candidateId: candidate.id,
    dedupeKey: candidate.dedupeKey,
    status: candidate.status,
    owner: "reviewer",
    priority: candidate.priority,
    frequency: candidate.frequency,
    severity: candidate.severity,
    createdAt: candidate.createdAt,
    updatedAt: candidate.updatedAt,
    evidence: candidate.evidence,
    proposal: {
      targetType: candidate.proposedChange.targetType,
      summary: candidate.proposedChange.summary,
      safeMode: "proposal-only",
      mutationAllowedBeforeApproval: false
    }
  };
}

function learningProposalView(proposal: ImprovementProposal, store: MeshStore, artifactPath?: string): PamLearningProposalView {
  return {
    ...(envelope("learningProposal", proposal.id, "learning", store.cwd, [{ candidateId: proposal.candidateId }]) as any),
    generatedAt: proposal.createdAt,
    status: proposal.lifecycle,
    proposalId: proposal.id,
    candidateId: proposal.candidateId,
    lifecycle: proposal.lifecycle,
    artifactPath,
    reviewerGate: proposal.reviewerGate,
    proposedChange: proposal.proposedChange,
    acceptedAction: proposal.acceptedAction,
    verification: proposal.verification,
    rollback: proposal.rollback,
    supersedes: proposal.supersedes ?? [],
    supersededBy: proposal.supersededBy ? [proposal.supersededBy] : []
  };
}

async function exportProposalArtifact(store: MeshStore, proposal: ImprovementProposal, outDir = DEFAULT_OUT): Promise<{ path: string; proposal: PamLearningProposalView }> {
  await mkdir(outDir, { recursive: true });
  const path = join(outDir, `${proposal.id}.json`);
  const view = learningProposalView(proposal, store, path);
  await writeFile(path, `${JSON.stringify(view, null, 2)}\n`);
  await new RuntimeRepo(store).linkArtifact({ artifactId: proposal.id, path, artifactType: "learningProposal" }).catch(() => undefined);
  return { path, proposal: view };
}

function evidenceFromCsv(value?: string): Array<EvidenceRef | string> { return value ? value.split(",").map(s => s.trim()).filter(Boolean) : []; }

export async function enqueueLearningsFromAudits(_store: MeshStore, paths: string[], _outDir = DEFAULT_OUT): Promise<{ candidates: PamLearningCandidateView[] }> {
  const kit = createPamImprovementKitForServices();
  const grouped = new Map<string, { items: any[]; audits: any[] }>();
  for (const path of paths) {
    const audit = await readJson(path);
    for (const f of findings(audit)) {
      const key = stableId("learning-key", `${f.kind}:${norm(f.text)}`);
      const bucket = grouped.get(key) ?? { items: [], audits: [] };
      bucket.items.push({ ...f, artifactId: audit.artifactId, path });
      bucket.audits.push(audit);
      grouped.set(key, bucket);
    }
  }
  const candidates: PamLearningCandidateView[] = [];
  for (const [key, bucket] of grouped) {
    const frequency = bucket.items.length;
    const worst = Math.max(...bucket.items.map(i => severityWeight[i.severity] ?? 20));
    const priority = worst + (frequency - 1) * 15;
    const sample = bucket.items[0];
    const candidate = await kit.improvements.upsertCandidate({
      domain: "pam",
      dedupeKey: key,
      severity: severityForKit(sample.severity),
      priority,
      evidence: bucket.items.map(evidenceFromFinding),
      proposedChange: { targetType: targetFrom(norm(sample.text)), summary: `Review recurring ${sample.kind}: ${sample.text}` }
    });
    candidates.push(learningCandidateView(candidate));
  }
  candidates.sort((a, b) => b.priority - a.priority || a.candidateId.localeCompare(b.candidateId));
  return { candidates };
}

export async function createLearningProposal(store: MeshStore, candidateId: string, outDir = DEFAULT_OUT): Promise<{ path: string; proposal: PamLearningProposalView }> {
  const kit = createPamImprovementKitForServices();
  const proposal = await kit.improvements.createProposal(candidateId, { rollbackPointer: `rollback-for-${candidateId}` });
  return exportProposalArtifact(store, proposal, outDir);
}

export async function transitionLearningProposal(store: MeshStore, proposalId: string, action: "approve" | "reject" | "verify" | "rollback" | "record-action", options: { note?: string; reviewer?: string; evidence?: string; commands?: string; actionType?: string; targetPaths?: string } = {}): Promise<PamLearningProposalView> {
  const kit = createPamImprovementKitForServices();
  const evidence = evidenceFromCsv(options.evidence);
  let transitionOptions: TransitionProposalOptions;
  if (action === "approve" || action === "reject") {
    transitionOptions = { reviewer: options.reviewer, note: options.note ?? (evidence.length ? `${action} evidence provided` : undefined), evidence: evidence.length ? evidence : options.note ? [`text:${options.note}`] : [] };
  } else if (action === "record-action") {
    transitionOptions = { actionType: options.actionType ?? "manual", summary: options.note, targetPaths: options.targetPaths?.split(",").filter(Boolean) ?? [], evidence };
  } else if (action === "verify") {
    transitionOptions = { note: options.note, commands: options.commands?.split(",").map(s => s.trim()).filter(Boolean) ?? [], evidence: evidence.length ? evidence : options.note ? [`text:${options.note}`] : [] };
  } else {
    transitionOptions = { note: options.note, evidence: evidence.length ? evidence : options.note ? [`text:${options.note}`] : [] };
  }
  const proposal = await kit.improvements.transitionProposal(proposalId, action, transitionOptions);
  return (await exportProposalArtifact(store, proposal)).proposal;
}

export async function supersedeLearningProposal(store: MeshStore, oldProposalId: string, newProposalId: string, note = ""): Promise<{ old: PamLearningProposalView; replacement: PamLearningProposalView }> {
  const kit = createPamImprovementKitForServices();
  await kit.improvements.supersedeProposal(oldProposalId, newProposalId, note);
  const kitStore = (kit as any).__store;
  const state = await kitStore.load();
  const oldProposal = state.proposals[oldProposalId] as ImprovementProposal | undefined;
  const newProposal = state.proposals[newProposalId] as ImprovementProposal | undefined;
  if (!oldProposal || !newProposal) throw new Error("Unknown proposal for supersession");
  const old = (await exportProposalArtifact(store, oldProposal)).proposal;
  const replacement = (await exportProposalArtifact(store, newProposal)).proposal;
  return { old, replacement };
}
