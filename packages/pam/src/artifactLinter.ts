// P13: schema-aware artifact/gate/GAP/FIX linter for mesh audit artifacts.
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

const roots = process.argv.slice(2).filter(arg => !arg.startsWith("--"));
const targetRoots = roots.length ? roots : ["../../docs/plans/persistent-agent-mesh-audit-learning/artifacts"];
const required = ["schemaVersion", "artifactType", "artifactId", "runId", "producedBy", "generatedAt", "repoSnapshot", "inputs", "status", "nextHandoff"];
const knownTypes = new Set(["implementation", "review", "validation", "meshEvent", "sessionAudit", "runAudit", "gateResult", "testResult", "plan", "contextPacket", "evidenceLedger", "learningCandidate", "learningProposal", "operationalReport"]);
async function files(root: string): Promise<string[]> { const s = await stat(root).catch(() => undefined); if (!s) return []; if (s.isFile()) return root.endsWith(".json") ? [root] : []; const entries = await readdir(root, { withFileTypes: true }); const nested = await Promise.all(entries.map(e => files(join(root, e.name)))); return nested.flat(); }
function isObject(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function ids(items: unknown, key = "id"): Set<string> { return new Set(Array.isArray(items) ? items.map((x: any) => x?.[key]).filter((x: unknown): x is string => typeof x === "string") : []); }
function hasEvidence(items: unknown): boolean { return Array.isArray(items) && items.length > 0; }
function evidenceIds(json: any): Set<string> { return ids(json.evidence); }
function lintEvidenceBackedClaims(json: any, issues: string[]): void {
  const evidence = evidenceIds(json);
  for (const claim of Array.isArray(json.claims) ? json.claims : []) {
    const citationIds = Array.isArray(claim.citationIds) ? claim.citationIds : [];
    const claimEvidenceIds = Array.isArray(claim.evidenceIds) ? claim.evidenceIds : [];
    if (!citationIds.length && !claimEvidenceIds.length) issues.push(`claimMissingEvidence:${claim.id ?? "unknown"}`);
    for (const evidenceId of claimEvidenceIds) if (!evidence.has(evidenceId)) issues.push(`claimReferencesMissingEvidence:${claim.id ?? "unknown"}:${evidenceId}`);
  }
  for (const result of Array.isArray(json.results) ? json.results : []) {
    const status = result.status;
    const resultEvidenceIds = Array.isArray(result.evidenceIds) ? result.evidenceIds : [];
    if ((status === "implemented" || status === "pass") && !resultEvidenceIds.length) issues.push(`resultPassMissingEvidence:${result.requirementId ?? result.id ?? "unknown"}`);
    for (const evidenceId of resultEvidenceIds) if (!evidence.has(evidenceId)) issues.push(`resultReferencesMissingEvidence:${result.requirementId ?? result.id ?? "unknown"}:${evidenceId}`);
  }
  for (const gap of [...(Array.isArray(json.gaps) ? json.gaps : []), ...(Array.isArray(json.blockingGaps) ? json.blockingGaps : [])]) {
    if ((gap.severity === "critical" || gap.severity === "major") && !hasEvidence(gap.evidence)) issues.push(`gapMissingEvidence:${gap.id ?? "unknown"}`);
  }
}
function lintArtifact(json: any): string[] {
  const issues: string[] = [];
  for (const key of required) if (!(key in json)) issues.push(`missing:${key}`);
  if (json.artifactType && !knownTypes.has(json.artifactType)) issues.push(`unknownArtifactType:${json.artifactType}`);
  if (!isObject(json.nextHandoff)) issues.push("nextHandoff:notObject");
  lintEvidenceBackedClaims(json, issues);
  const fixIds = ids(json.fixes);
  for (const finding of Array.isArray(json.findings) ? json.findings : []) {
    if ((finding.severity === "major" || finding.severity === "critical") && !Array.isArray(finding.fixIds)) issues.push(`findingMissingFixIds:${finding.id ?? "unknown"}`);
    for (const fixId of finding.fixIds ?? []) if (!fixIds.has(fixId)) issues.push(`findingReferencesMissingFix:${finding.id ?? "unknown"}:${fixId}`);
  }
  const gapIds = new Set([...ids(json.findings), ...ids(json.gapCandidates, "gapId")]);
  for (const fix of Array.isArray(json.fixes) ? json.fixes : []) for (const gapId of fix.gapIds ?? []) if (!gapIds.has(gapId)) issues.push(`fixReferencesMissingGap:${fix.id}:${gapId}`);
  if ((json.artifactType === "sessionAudit" || json.artifactType === "runAudit") && !Array.isArray(json.gates)) issues.push("auditMissingGates");
  const gateIds = new Set<string>();
  for (const gate of Array.isArray(json.gates) ? json.gates : []) {
    if (!gate.gateId) issues.push("gateMissingId");
    else if (gateIds.has(gate.gateId)) issues.push(`gateDuplicateId:${gate.gateId}`);
    else gateIds.add(gate.gateId);
    if (!new Set(["pass", "warn", "fail"]).has(gate.status)) issues.push(`gateInvalidStatus:${gate.gateId ?? "unknown"}`);
    if (!Array.isArray(gate.evidence)) issues.push(`gateMissingEvidence:${gate.gateId ?? "unknown"}`);
    if ((gate.status === "warn" || gate.status === "fail") && !hasEvidence(gate.evidence)) issues.push(`gateWarnFailMissingEvidence:${gate.gateId ?? "unknown"}`);
  }
  if ((json.artifactType === "sessionAudit" || json.artifactType === "runAudit") && !gateIds.has("P13-artifact-linter-readiness")) issues.push("auditMissingGate:P13-artifact-linter-readiness");
  if (json.artifactType === "sessionAudit") {
    for (const key of ["sessionPath", "timeline", "rollup", "evidenceSpans", "gapCandidates"]) if (!(key in json)) issues.push(`sessionAuditMissing:${key}`);
  }
  if (json.artifactType === "runAudit") {
    for (const key of ["run", "tasks", "agents", "finalOutcome", "evidence", "gapCandidates", "sessionAudits", "gateResults", "fixRecords"]) if (!(key in json)) issues.push(`runAuditMissing:${key}`);
    if (Array.isArray(json.tasks) && json.tasks.length > 0 && Array.isArray(json.sessionAudits) && json.sessionAudits.length === 0) issues.push("runAuditNoSessionAuditLinkage");
  }
  if (json.artifactType === "learningCandidate") {
    for (const key of ["candidateId", "dedupeKey", "owner", "priority", "frequency", "severity", "evidence", "proposal"]) if (!(key in json)) issues.push(`learningCandidateMissing:${key}`);
    if (!hasEvidence(json.evidence)) issues.push("learningCandidateMissingEvidence");
    if (json.proposal?.safeMode !== "proposal-only" || json.proposal?.mutationAllowedBeforeApproval !== false) issues.push("learningCandidateUnsafeMutationPolicy");
  }
  if (json.artifactType === "operationalReport") {
    for (const key of ["sourceOfTruth", "redaction", "window", "meshHealth", "auditTrends", "recurrentFailures", "agentQuality", "tokenCostBudgets", "learningImpact", "artifactHealth"]) if (!(key in json)) issues.push(`operationalReportMissing:${key}`);
    if (json.sourceOfTruth !== false || json.status !== "projection-only") issues.push("operationalReportNotProjectionOnly");
    if (!json.redaction?.notes || !Array.isArray(json.redaction?.redactedFields)) issues.push("operationalReportMissingRedactionPolicy");
  }
  if (json.artifactType === "learningProposal") {
    for (const key of ["proposalId", "candidateId", "lifecycle", "reviewerGate", "proposedChange", "verification", "rollback", "supersedes", "supersededBy"]) if (!(key in json)) issues.push(`learningProposalMissing:${key}`);
    if (json.proposedChange?.mutationPolicy !== "no-mutation-before-approval") issues.push("learningProposalUnsafeMutationPolicy");
    if (json.reviewerGate?.required !== true) issues.push("learningProposalMissingReviewerGate");
    if ((json.lifecycle === "approved" || json.lifecycle === "verified" || json.lifecycle === "rolledBack") && (!json.reviewerGate?.reviewer || !json.reviewerGate?.decidedAt || !hasEvidence(json.reviewerGate?.evidence))) issues.push("learningProposalApprovalMissingReviewerEvidence");
    if ((json.lifecycle === "verified" || json.lifecycle === "rolledBack") && !json.acceptedAction) issues.push("learningProposalMissingAcceptedAction");
    if (json.acceptedAction && (!json.acceptedAction.summary || !Array.isArray(json.acceptedAction.evidence))) issues.push("learningProposalInvalidAcceptedAction");
    if (json.lifecycle === "verified" && (!Array.isArray(json.verification?.commands) || !json.verification.commands.length) && !hasEvidence(json.verification?.evidence)) issues.push("learningProposalVerifiedWithoutEvidence");
    if (json.rollback?.required !== true || !json.rollback?.pointer) issues.push("learningProposalMissingRollbackPointer");
    if (json.lifecycle === "rolledBack" && (!hasEvidence(json.rollback?.evidence) || !json.rollback?.rolledBackAt)) issues.push("learningProposalRollbackMissingEvidence");
  }
  return issues;
}
const results: { path: string; ok: boolean; issues: string[] }[] = [];
for (const root of targetRoots) for (const path of await files(root)) {
  const issues: string[] = [];
  try { issues.push(...lintArtifact(JSON.parse(await readFile(path, "utf8")))); }
  catch (error) { issues.push(`parse:${error instanceof Error ? error.message : String(error)}`); }
  results.push({ path, ok: issues.length === 0, issues });
}
const ok = results.every(r => r.ok);
console.log(JSON.stringify({ ok, checked: results.length, results }, null, 2));
if (!ok) process.exit(1);
