import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ImprovementKitApi } from "@oneopane/shared/improvement";
import { importPamFeedback } from "@oneopane/shared/storage";
import { buildThinkMessage } from "@oneopane/shared/improvement";
import type { FeedbackKind, FeedbackSeverity } from "@oneopane/shared/improvement";
import { feedbackCommandCompletions } from "./completions";
import { commandParts, hasFlag, nonFlags, numberValue, parseTargetRef, splitCsv, value } from "./args";
import { handleProposalCommand } from "./proposalCommands";
import { notify, sendUserMessage } from "../ui/notify";

export function registerFeedbackCommands(pi: ExtensionAPI, kit: ImprovementKitApi): void {
  pi.registerCommand("fb", {
    description: "Record and inspect generic Improvement Kit feedback",
    getArgumentCompletions: feedbackCommandCompletions,
    handler: async (rawArgs: unknown, ctx: unknown) => {
      const args = commandParts(rawArgs);
      const action = args.shift();
      try {
        switch (action) {
          case undefined:
          case "help": return notify(ctx, usage(), "info");
          case "domains": return handleDomains(ctx, kit);
          case "import-pam": return handleImportPam(ctx, kit, args);
          case "note": return handleNote(ctx, kit, args);
          case "decision": return handleDecision(ctx, kit, args);
          case "annotate": return handleAnnotate(ctx, kit, args);
          case "protocol": return handleProtocol(ctx, kit, args);
          case "list": return handleList(ctx, kit, args);
          case "find-session":
          case "session-find": return handleFindSession(ctx, kit, args);
          case "think": return handleThink(pi, ctx, args);
          case "propose":
          case "candidates":
          case "proposals": return void await handleProposalCommand(ctx, kit, action, args);
          default: return notify(ctx, `Unknown /fb action: ${action}\n${usage()}`, "error");
        }
      } catch (error) {
        notify(ctx, error instanceof Error ? error.message : String(error), "error");
      }
    }
  } as any);
}

function usage(): string {
  return "Usage: /fb note <text> [--domain id] [--category id] [--target type:id] | /fb decision --topic id --decision text --reason text | /fb annotate --target type:id --note text | /fb protocol <topic> <notes...> | /fb list [--domain id] [--n 20] | /fb find-session <query> [--record] | /fb think [--domain id] <freeform>";
}

async function handleDomains(ctx: unknown, kit: ImprovementKitApi): Promise<void> {
  const domains = kit.domains.list();
  notify(ctx, domains.length ? domains.map(d => `${d.id}${d.autoDiscovered ? " (auto)" : ""}: ${d.displayName}`).join("\n") : "No feedback domains registered.");
}

async function handleNote(ctx: unknown, kit: ImprovementKitApi, args: string[]): Promise<void> {
  const text = value(args, "text") ?? nonFlags(args).join(" ");
  if (!text.trim()) throw new Error("/fb note requires text");
  const record = await kit.feedback.record({
    domain: value(args, "domain"),
    category: value(args, "category"),
    kind: (value(args, "kind") as FeedbackKind | undefined) ?? "note",
    title: value(args, "title") ?? value(args, "topic"),
    body: text,
    severity: value(args, "severity", "info") as FeedbackSeverity,
    labels: splitCsv(value(args, "labels")),
    target: parseTargetRef(value(args, "target")),
    evidence: splitCsv(value(args, "evidence")) as any,
    sessionPath: value(args, "session"),
    source: { type: "user", id: "fb-command" }
  });
  notify(ctx, `Recorded feedback ${record.id}`, "success");
}

async function handleDecision(ctx: unknown, kit: ImprovementKitApi, args: string[]): Promise<void> {
  const decision = value(args, "decision") ?? nonFlags(args).join(" ");
  const reason = value(args, "reason");
  const topic = value(args, "topic") ?? value(args, "title");
  if (!decision?.trim()) throw new Error("/fb decision requires --decision text");
  if (!reason?.trim()) throw new Error("/fb decision requires --reason text");
  const record = await kit.feedback.record({
    domain: value(args, "domain"),
    category: value(args, "category", "decision"),
    kind: "decision",
    title: topic,
    body: `${decision}\n\nReason:\n${reason}`,
    severity: value(args, "severity", "info") as FeedbackSeverity,
    evidence: splitCsv(value(args, "evidence")) as any,
    sessionPath: value(args, "session"),
    source: { type: "user", id: "fb-command" }
  });
  notify(ctx, `Recorded decision ${record.id}`, "success");
}

async function handleAnnotate(ctx: unknown, kit: ImprovementKitApi, args: string[]): Promise<void> {
  const note = value(args, "note") ?? nonFlags(args).join(" ");
  const target = parseTargetRef(value(args, "target"));
  if (!target) throw new Error("/fb annotate requires --target type:id");
  if (!note.trim()) throw new Error("/fb annotate requires --note text");
  const record = await kit.feedback.record({
    domain: value(args, "domain"),
    category: value(args, "category", "annotation"),
    kind: "annotation",
    body: note,
    target,
    severity: value(args, "severity", "info") as FeedbackSeverity,
    evidence: splitCsv(value(args, "evidence")) as any,
    source: { type: "user", id: "fb-command" }
  });
  notify(ctx, `Recorded annotation ${record.id}`, "success");
}

async function handleProtocol(ctx: unknown, kit: ImprovementKitApi, args: string[]): Promise<void> {
  const topic = value(args, "topic") ?? nonFlags(args)[0] ?? "general";
  const text = value(args, "notes") ?? nonFlags(args).slice(value(args, "topic") ? 0 : 1).join(" ");
  if (!text.trim()) throw new Error("/fb protocol requires notes");
  const record = await kit.feedback.record({
    domain: value(args, "domain"),
    category: value(args, "category", "protocol"),
    kind: "protocol",
    title: topic,
    body: text,
    severity: value(args, "severity", "info") as FeedbackSeverity,
    evidence: splitCsv(value(args, "evidence")) as any,
    source: { type: "user", id: "fb-command" }
  });
  notify(ctx, `Recorded protocol feedback ${record.id}`, "success");
}

async function handleList(ctx: unknown, kit: ImprovementKitApi, args: string[]): Promise<void> {
  const records = await kit.feedback.list({
    domain: value(args, "domain"),
    category: value(args, "category"),
    kind: value(args, "kind") as FeedbackKind | undefined,
    limit: numberValue(args, "n", numberValue(args, "limit", 20))
  });
  if (!records.length) return notify(ctx, "No feedback records found.");
  notify(ctx, records.map(r => `${r.id} ${r.domain}/${r.category} ${r.severity} ${r.title ? `${r.title}: ` : ""}${r.body.split("\n")[0]}`).join("\n"));
}

async function handleFindSession(ctx: unknown, kit: ImprovementKitApi, args: string[]): Promise<void> {
  const query = value(args, "query") ?? nonFlags(args).join(" ");
  if (!query.trim()) throw new Error("/fb find-session requires a query");
  const result = await kit.evidence.searchSessions({
    query,
    root: value(args, "root"),
    limit: numberValue(args, "limit", 10),
    maxFiles: value(args, "max-files") ? numberValue(args, "max-files", 300) : undefined,
    since: value(args, "since"),
    until: value(args, "until"),
    domain: value(args, "domain"),
    feedbackId: value(args, "feedback"),
    record: hasFlag(args, "record")
  });
  const lines = result.results.map(r => `${r.path}:${r.line} score=${r.score} ${r.snippet}`);
  notify(ctx, lines.length ? lines.join("\n") : `No session matches for ${query}`);
}

async function handleImportPam(ctx: unknown, kit: ImprovementKitApi, args: string[]): Promise<void> {
  const pamRoot = value(args, "path") ?? value(args, "pam-root") ?? nonFlags(args)[0] ?? "agent/extensions/pam";
  const report = await importPamFeedback({ pamRoot, storeDir: (kit as any).__store?.storeDir, pamStorePath: value(args, "state") });
  notify(ctx, `Imported PAM legacy data: feedback=${report.feedback} candidates=${report.candidates} proposals=${report.proposals} sessionSearches=${report.sessionSearches} skipped=${report.skipped}${report.warnings.length ? ` warnings=${report.warnings.length}` : ""}`, report.warnings.length ? "warning" : "success");
}

function handleThink(pi: ExtensionAPI, ctx: unknown, args: string[]): void {
  const domain = value(args, "domain", "general")!;
  const feedback = value(args, "text") ?? nonFlags(args).join(" ");
  if (!feedback.trim()) throw new Error("/fb think requires feedback text");
  sendUserMessage(pi, ctx, buildThinkMessage(feedback, domain));
  notify(ctx, "Queued Improvement Kit thinking prompt.", "success");
}
