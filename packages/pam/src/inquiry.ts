// P10A: read-only side-channel inquiry execution with evidence context and invariants.
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import type { InquiryRecord } from "./core/types/governance";
import type { Json, MeshState } from "./core/types/runtime";
import { MeshStore } from "./store";
import { GovernanceRepo } from "./core/storage/governanceRepo";
import { parsePiSession } from "./sessionParser";

function hashText(value: string): string { return createHash("sha256").update(value).digest("hex"); }
async function fileHash(path?: string): Promise<string | undefined> { if (!path) return undefined; return hashText(await readFile(path, "utf8").catch(() => "")); }
function stableStateSlice(state: MeshState, inquiry: InquiryRecord): Json {
  const taskIds = new Set<string>();
  if (inquiry.taskId) taskIds.add(inquiry.taskId);
  for (const task of Object.values(state.tasks)) if ((inquiry.runId && task.runId === inquiry.runId) || (inquiry.agentId && task.agentId === inquiry.agentId)) taskIds.add(task.taskId);
  const tasks = [...taskIds].sort().map(taskId => {
    const task = state.tasks[taskId];
    return task ? { ...task, prompt: "[REDACTED]" } : undefined;
  }).filter(Boolean);
  const agents = Object.values(state.agents).filter(agent => agent.agentId === inquiry.agentId || tasks.some((task: any) => task.agentId === agent.agentId)).map(agent => ({ ...agent, systemPrompt: agent.systemPrompt ? "[REDACTED]" : undefined }));
  return {
    run: inquiry.runId ? state.runs[inquiry.runId] : undefined,
    tasks,
    agents,
    inbox: [...state.inbox],
    outbox: [...state.outbox],
    messages: Object.values(state.messages).filter(message => taskIds.has(message.taskId)),
    activeOutputRefs: tasks.map((task: any) => ({ taskId: task.taskId, outputRef: task.outputRef }))
  } as Json;
}
function redactAgent(agent: any): any { return agent ? { ...agent, systemPrompt: agent.systemPrompt ? "[REDACTED]" : undefined } : undefined; }
function activeWorktreeSummary(store: MeshStore): string {
  const storeRel = relative(store.cwd, store.dir).replaceAll("\\", "/");
  const isAuditStoreLine = (line: string) => storeRel && !storeRel.startsWith("..") && line.includes(storeRel);
  const jj = spawnSync("jj", ["diff", "--stat"], { cwd: store.cwd, encoding: "utf8" });
  const git = spawnSync("git", ["status", "--short"], { cwd: store.cwd, encoding: "utf8" });
  const raw = jj.status === 0 ? jj.stdout : git.stdout;
  return raw.split("\n").filter(line => line && !isAuditStoreLine(line)).join("\n");
}
async function invariants(store: MeshStore, inquiry: InquiryRecord): Promise<Record<string, unknown>> {
  const state = await store.load();
  const sessionHash = await fileHash(inquiry.sessionPath);
  return {
    protectedStateSha256: hashText(JSON.stringify(stableStateSlice(state, inquiry))),
    queuesSha256: hashText(JSON.stringify({ inbox: state.inbox, outbox: state.outbox })),
    activePromptSha256: inquiry.taskId && state.tasks[inquiry.taskId] ? hashText(state.tasks[inquiry.taskId].prompt) : undefined,
    activeOutputRefsSha256: hashText(JSON.stringify(Object.values(state.tasks).filter(t => t.runId === inquiry.runId || t.taskId === inquiry.taskId).map(t => ({ taskId: t.taskId, outputRef: t.outputRef })).sort((a, b) => a.taskId.localeCompare(b.taskId)))),
    activeSessionSha256: sessionHash,
    activeWorktreeSummarySha256: hashText(activeWorktreeSummary(store)),
    auditStoreSha256: hashText(JSON.stringify({ inquiries: state.inquiries, artifacts: state.artifacts }))
  };
}
function compare(before: Record<string, unknown>, after: Record<string, unknown>) {
  const activePromptUnchanged = before.activePromptSha256 === after.activePromptSha256;
  const activeSessionUnchanged = before.activeSessionSha256 === after.activeSessionSha256;
  const worktreeUnchanged = before.activeWorktreeSummarySha256 === after.activeWorktreeSummarySha256;
  const queuesUnchanged = before.queuesSha256 === after.queuesSha256;
  const outputPathUnchanged = before.activeOutputRefsSha256 === after.activeOutputRefsSha256;
  const protectedStateUnchanged = before.protectedStateSha256 === after.protectedStateSha256;
  return { readOnly: true, mutatedActiveState: !(protectedStateUnchanged && activePromptUnchanged && activeSessionUnchanged && worktreeUnchanged && queuesUnchanged && outputPathUnchanged), protectedStateUnchanged, activePromptUnchanged, activeSessionUnchanged, worktreeUnchanged, queuesUnchanged, outputPathUnchanged, permittedAuditStoreMutation: before.auditStoreSha256 !== after.auditStoreSha256, before, after };
}
export async function assembleInquiryContext(store: MeshStore, inquiry: InquiryRecord): Promise<Json[]> {
  const state = await store.load();
  const eventsText = await readFile(store.eventsPath, "utf8").catch(() => "");
  const relatedEvents = eventsText.split("\n").filter(Boolean).map(line => JSON.parse(line)).filter((e: any) => e.runId === inquiry.runId || e.causality?.taskId === inquiry.taskId || e.causality?.runId === inquiry.runId).slice(-40);
  const parsed = inquiry.sessionPath ? await parsePiSession(inquiry.sessionPath).catch(error => ({ error: error instanceof Error ? error.message : String(error) })) : undefined;
  return [{
    inquiryId: inquiry.inquiryId,
    question: inquiry.question,
    links: { runId: inquiry.runId, taskId: inquiry.taskId, agentId: inquiry.agentId, sessionPath: inquiry.sessionPath },
    task: inquiry.taskId && state.tasks[inquiry.taskId] ? { ...state.tasks[inquiry.taskId], prompt: "[REDACTED]" } : undefined,
    agent: inquiry.agentId ? redactAgent(state.agents[inquiry.agentId]) : undefined,
    artifacts: Object.values(state.artifacts).filter(a => inquiry.evidence.some(e => JSON.stringify(e).includes(a.artifactId))),
    parsedSession: parsed && "rollup" in parsed ? { sessionId: parsed.header?.id, rollup: parsed.rollup, evidenceSpans: parsed.evidenceSpans.slice(0, 25) } : parsed,
    relatedEvents: relatedEvents.map((e: any) => ({ eventId: e.eventId, eventType: e.eventType, generatedAt: e.generatedAt }))
  } as Json];
}
function finalTextFromJson(stdout: string): string | undefined {
  let text: string | undefined;
  for (const line of stdout.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    try { const event = JSON.parse(line); if (event.type === "message_end" && event.message?.role === "assistant") text = (event.message.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join(""); } catch { /* ignore */ }
  }
  return text;
}
export async function executeReadOnlyInquiry(store: MeshStore, inquiryId: string, options: { piBin?: string; invokePi?: boolean; timeoutMs?: number } = {}): Promise<InquiryRecord> {
  const state = await store.load(); const inquiry = state.inquiries[inquiryId]; if (!inquiry) throw new Error(`Unknown inquiry: ${inquiryId}`);
  const before = await invariants(store, inquiry);
  const context = await assembleInquiryContext(store, inquiry);
  let answer = `Read-only inquiry answer generated from durable mesh/session evidence. Evidence items: ${context.length}. This side-channel did not dispatch into the active agent session.`;
  let inquirySessionPath: string | undefined;
  const inquiryIsolationPolicy = { mode: options.invokePi ? "pi-invoked-evidence-bounded" : "controller-evidence-bounded", tools: "none", extensions: "none", session: "separate-inquiry-session-outside-worktree", mayMutateActivePrompt: false, mayMutateActiveSession: false, mayMutateWorktree: false, mayMutateQueues: false, mayMutateActiveOutputPath: false, mayWriteAuditEvidence: true, auditStoreWrites: ["inquiry.answer", "inquiry.executed.read_only", "inquiry.isolation"], answerUse: "audit-evidence-not-task-steering" };
  context.push({ inquiryIsolationPolicy });
  if (options.invokePi) {
    const inquirySessionDir = join(tmpdir(), "pam-inquiry-sessions");
    await mkdir(inquirySessionDir, { recursive: true });
    inquirySessionPath = `${inquirySessionDir}/${inquiryId}.jsonl`;
    const prompt = `Answer this read-only side-channel inquiry using only the evidence JSON below. Evidence-bounded policy: do not use tools, do not ask to inspect additional files, and mark any claim unsupported if it is not grounded in the provided JSON. Do not request or perform writes.\n\nQuestion: ${inquiry.question}\n\nEvidence JSON:\n${JSON.stringify(context, null, 2)}`;
    const child = spawnSync(options.piBin ?? "pi", ["--mode", "json", "-p", "--session", inquirySessionPath, "--session-dir", inquirySessionDir, "--no-tools", "--no-extensions"], { cwd: store.cwd, input: prompt, encoding: "utf8", timeout: options.timeoutMs ?? 600000, env: { ...process.env, PAM_INQUIRY_ID: inquiryId, PAM_READ_ONLY: "1", PAM_EVIDENCE_BOUNDED: "1", PAM_NO_TOOLS: "1", PAM_MESH_STORE: store.dir } });
    answer = finalTextFromJson(child.stdout) ?? answer;
    context.push({ inquirySessionPath, piExitStatus: child.status, stdoutSha256: hashText(child.stdout), stderrSha256: hashText(child.stderr), effectiveInquiryIsolationPolicy: inquiryIsolationPolicy });
  }
  const updated = await new GovernanceRepo(store).answerInquiry(inquiryId, answer, context);
  const after = await invariants(store, updated);
  const afterInquiry = await store.update("inquiry.executeReadOnly.isolation", state => { const inquiry = state.inquiries[inquiryId]; if (!inquiry) throw new Error(`Unknown inquiry: ${inquiryId}`); inquiry.isolation = compare(before, after) as any; return inquiry; });
  await store.record("inquiry.executed.read_only", [{ ...afterInquiry, inquirySessionPath, effectiveInquiryIsolationPolicy: inquiryIsolationPolicy }], { runId: afterInquiry.runId ?? "inquiry", actor: { type: "system", id: "read-only-inquiry" }, inputs: [{ inquiryId, invokePi: !!options.invokePi, effectiveInquiryIsolationPolicy: inquiryIsolationPolicy }], causality: { runId: afterInquiry.runId, taskId: afterInquiry.taskId } });
  return afterInquiry;
}
