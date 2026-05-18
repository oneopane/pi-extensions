// P10: read-only Pi session JSONL parser.
import { readFile } from "node:fs/promises";

export interface ParsedPiSession { sessionPath: string; header?: any; entries: any[]; activeBranch: any[]; branches: { leafId: string; entryIds: string[] }[]; rollup: { messages: number; toolCalls: number; toolResults: number; bashExecutions: number; customEntries: number; customMessages: number; branchSummaries: number; compactions: number; labels: number; modelChanges: number; thinkingLevelChanges: number; sessionInfoEntries: number; errors: number; aborted: number; parseErrors: number; tokens: number; cost: number; tokensBeforeCompaction: number }; evidenceSpans: { entryId?: string; line: number; type: string; role?: string; timestamp?: string; error?: string; summary?: string }[]; parserErrors: { line: number; error: string }[] }

export async function parsePiSession(sessionPath: string): Promise<ParsedPiSession> {
  const text = await readFile(sessionPath, "utf8");
  const lines = text.split("\n").filter(Boolean);
  const entries: any[] = []; let header: any;
  const byId = new Map<string, any>(); const children = new Map<string | null, string[]>();
  const evidenceSpans: ParsedPiSession["evidenceSpans"] = [];
  const parserErrors: ParsedPiSession["parserErrors"] = [];
  lines.forEach((line, i) => {
    let entry: any;
    try { entry = JSON.parse(line); } catch (error) { const message = error instanceof Error ? error.message : String(error); parserErrors.push({ line: i + 1, error: message }); evidenceSpans.push({ line: i + 1, type: "parse_error", error: message }); return; }
    if (entry.type === "session") { header = entry; evidenceSpans.push({ line: i + 1, type: "session", timestamp: entry.timestamp }); return; }
    entries.push(entry); if (entry.id) byId.set(entry.id, entry);
    const p = entry.parentId ?? null; children.set(p, [...(children.get(p) ?? []), entry.id]);
    evidenceSpans.push({ entryId: entry.id, line: i + 1, type: entry.type, role: entry.message?.role, timestamp: entry.timestamp });
  });
  const leaves = entries.filter(e => e.id && !(children.get(e.id)?.length));
  const branchFor = (leaf: any) => { const path: any[] = []; let cur = leaf; const seen = new Set<string>(); while (cur?.id && !seen.has(cur.id)) { seen.add(cur.id); path.unshift(cur); cur = cur.parentId ? byId.get(cur.parentId) : undefined; } return path; };
  const activeBranch = leaves.length ? branchFor(leaves[leaves.length - 1]) : [];
  const rollup = { messages: 0, toolCalls: 0, toolResults: 0, bashExecutions: 0, customEntries: 0, customMessages: 0, branchSummaries: 0, compactions: 0, labels: 0, modelChanges: 0, thinkingLevelChanges: 0, sessionInfoEntries: 0, errors: 0, aborted: 0, parseErrors: parserErrors.length, tokens: 0, cost: 0, tokensBeforeCompaction: 0 };
  for (const e of activeBranch) {
    if (e.type === "message") { rollup.messages++; const m = e.message ?? {}; if (m.role === "toolResult") rollup.toolResults++; if (m.role === "bashExecution") rollup.bashExecutions++; if (m.role === "custom") rollup.customMessages++; if (m.isError || m.stopReason === "error" || m.errorMessage) rollup.errors++; if (m.stopReason === "aborted" || m.cancelled) rollup.aborted++; for (const c of Array.isArray(m.content) ? m.content : []) if (c.type === "toolCall") rollup.toolCalls++; if (m.usage) { rollup.tokens += Number(m.usage.totalTokens ?? 0); rollup.cost += Number(m.usage.cost?.total ?? 0); } }
    if (e.type === "custom") rollup.customEntries++;
    if (e.type === "custom_message") rollup.customMessages++;
    if (e.type === "branch_summary") rollup.branchSummaries++;
    if (e.type === "compaction") { rollup.compactions++; rollup.tokensBeforeCompaction += Number(e.tokensBefore ?? 0); }
    if (e.type === "label") rollup.labels++;
    if (e.type === "model_change") rollup.modelChanges++;
    if (e.type === "thinking_level_change") rollup.thinkingLevelChanges++;
    if (e.type === "session_info") rollup.sessionInfoEntries++;
  }
  return { sessionPath, header, entries, activeBranch, branches: leaves.map(l => ({ leafId: l.id, entryIds: branchFor(l).map(e => e.id) })), rollup, evidenceSpans, parserErrors };
}
