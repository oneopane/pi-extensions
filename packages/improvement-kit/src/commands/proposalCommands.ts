import type { ImprovementKitApi } from "@oneopane/shared/improvement";
import { candidateLine, proposalLine } from "../ui/proposalView";
import { notify } from "../ui/notify";
import { nonFlags, numberValue, splitCsv, value } from "./args";

export async function handleProposalCommand(ctx: unknown, kit: ImprovementKitApi, action: string | undefined, args: string[]): Promise<boolean> {
  if (action === "propose") {
    let candidateId = value(args, "candidate") ?? nonFlags(args)[0];
    const from = value(args, "from");
    if (from?.startsWith("feedback:")) {
      const feedbackId = from.slice("feedback:".length);
      const record = await kit.feedback.get(feedbackId);
      if (!record) throw new Error(`Unknown feedback record: ${feedbackId}`);
      const candidate = await kit.improvements.upsertCandidate({
        domain: record.domain,
        dedupeKey: `feedback:${record.id}`,
        severity: record.severity,
        evidence: [{ kind: "ref", ref: `feedback:${record.id}` }, ...record.evidence],
        proposedChange: {
          targetType: record.target?.type ?? record.category ?? "feedback",
          summary: record.title ? `${record.title}: ${firstLine(record.body)}` : firstLine(record.body)
        }
      });
      candidateId = candidate.id;
    }
    if (!candidateId) throw new Error("/fb propose requires candidate id, --candidate id, or --from feedback:<id>");
    const proposal = await kit.improvements.createProposal(candidateId, { evidence: splitCsv(value(args, "evidence")) as any, rollbackPointer: value(args, "rollback") });
    notify(ctx, `Created proposal ${proposal.id}`, "success");
    return true;
  }
  if (action === "candidates") {
    const sub = args.shift() ?? "list";
    if (sub !== "list") throw new Error(`Unknown /fb candidates action: ${sub}`);
    const candidates = await kit.improvements.listCandidates({ domain: value(args, "domain"), status: value(args, "status"), limit: numberValue(args, "n", numberValue(args, "limit", 20)) });
    notify(ctx, candidates.length ? candidates.map(candidateLine).join("\n") : "No improvement candidates found.");
    return true;
  }
  if (action !== "proposals") return false;
  const sub = args.shift() ?? "list";
  switch (sub) {
    case "list": {
      const proposals = await kit.improvements.listProposals({ domain: value(args, "domain"), lifecycle: value(args, "status") ?? value(args, "lifecycle"), limit: numberValue(args, "n", numberValue(args, "limit", 20)) });
      notify(ctx, proposals.length ? proposals.map(proposalLine).join("\n") : "No improvement proposals found.");
      return true;
    }
    case "approve": {
      const id = requireProposalId(args, sub);
      const proposal = await kit.improvements.transitionProposal(id, "approve", { reviewer: value(args, "reviewer"), note: value(args, "note"), evidence: splitCsv(value(args, "evidence")) as any });
      notify(ctx, `Approved proposal ${proposal.id}`, "success");
      return true;
    }
    case "reject": {
      const id = requireProposalId(args, sub);
      const proposal = await kit.improvements.transitionProposal(id, "reject", { reviewer: value(args, "reviewer"), note: value(args, "note"), evidence: splitCsv(value(args, "evidence")) as any });
      notify(ctx, `Rejected proposal ${proposal.id}`, "success");
      return true;
    }
    case "action":
    case "record-action": {
      const id = requireProposalId(args, sub);
      const proposal = await kit.improvements.transitionProposal(id, "record-action", { actionType: value(args, "action-type") ?? value(args, "type"), summary: value(args, "summary") ?? nonFlags(args).slice(1).join(" "), targetPaths: splitCsv(value(args, "paths") ?? value(args, "target-paths")), evidence: splitCsv(value(args, "evidence")) as any });
      notify(ctx, `Recorded accepted action for proposal ${proposal.id}`, "success");
      return true;
    }
    case "verify": {
      const id = requireProposalId(args, sub);
      const proposal = await kit.improvements.transitionProposal(id, "verify", { commands: splitCommands(value(args, "commands") ?? nonFlags(args).slice(1).join(" ")), verificationStatus: (value(args, "status") as any) ?? "passed", evidence: splitCsv(value(args, "evidence")) as any });
      notify(ctx, `Verified proposal ${proposal.id}: ${proposal.verification.status}`, proposal.verification.status === "passed" ? "success" : "warning");
      return true;
    }
    case "rollback": {
      const id = requireProposalId(args, sub);
      const proposal = await kit.improvements.transitionProposal(id, "rollback", { rollbackPointer: value(args, "rollback") ?? value(args, "pointer"), evidence: splitCsv(value(args, "evidence")) as any });
      notify(ctx, `Rolled back proposal ${proposal.id}`, "warning");
      return true;
    }
    default:
      throw new Error(`Unknown /fb proposals action: ${sub}`);
  }
}

function requireProposalId(args: string[], action: string): string {
  const id = value(args, "id") ?? nonFlags(args)[0];
  if (!id) throw new Error(`/fb proposals ${action} requires proposal id`);
  return id;
}

function splitCommands(raw: string | undefined): string[] {
  return raw?.split(/\s*;;\s*|\s*\|\|\s*/).map(item => item.trim()).filter(Boolean) ?? [];
}

function firstLine(text: string): string {
  return text.split(/\r?\n/)[0].trim() || "Review feedback record";
}
