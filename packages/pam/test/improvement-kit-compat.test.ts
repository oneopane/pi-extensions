import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../src/store";
import { serviceContext } from "../src/services/context";
import { improveService, protocolService } from "../src/services/improvement";
import { sessionFindService } from "../src/services/sessions";
import { createLearningProposalService, enqueueLearningsService, listLearningCandidatesService, transitionLearningProposalService } from "../src/services/learning";
import { ImprovementKitStore } from "../../improvement-kit/src/storage/store";
import { registerGovernanceTools } from "../src/registerGovernanceTools";

let root = "";
let oldKitStore: string | undefined;
let oldRoots: string | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pam-improvement-kit-compat-"));
  oldKitStore = process.env.IMPROVEMENT_KIT_STORE_DIR;
  oldRoots = process.env.IMPROVEMENT_KIT_SESSION_ROOTS;
  process.env.IMPROVEMENT_KIT_STORE_DIR = join(root, "kit");
  process.env.IMPROVEMENT_KIT_SESSION_ROOTS = join(root, "sessions");
});

afterEach(async () => {
  if (oldKitStore === undefined) delete process.env.IMPROVEMENT_KIT_STORE_DIR; else process.env.IMPROVEMENT_KIT_STORE_DIR = oldKitStore;
  if (oldRoots === undefined) delete process.env.IMPROVEMENT_KIT_SESSION_ROOTS; else process.env.IMPROVEMENT_KIT_SESSION_ROOTS = oldRoots;
  await rm(root, { recursive: true, force: true });
});

async function pamServiceContext() {
  const store = new MeshStore(join(root, "pam-store"), root);
  await store.init();
  return serviceContext(store);
}

describe("PAM Improvement Kit compatibility wrappers", () => {
  test("improve/protocol services record in Improvement Kit and preserve legacy shapes", async () => {
    const ctx = await pamServiceContext();
    const note = await improveService(ctx, { action: "note", note: "kit note", topic: "topic" }, { logDir: join(root, "logs") });
    const protocol = await protocolService(ctx, { action: "oracle", question: "route?", kind: "decision" }, { logDir: join(root, "logs") });
    const kitState = await new ImprovementKitStore(process.env.IMPROVEMENT_KIT_STORE_DIR).load();
    expect(note.record.id).toMatch(/^fb-/);
    expect(protocol.record.type).toBe("oracle-routing");
    expect(Object.values(kitState.feedbackRecords).map(r => r.domain)).toEqual(["pam", "pam"]);
  });

  test("sessionFindService delegates search recording to Improvement Kit", async () => {
    await mkdir(join(root, "sessions"), { recursive: true });
    await writeFile(join(root, "sessions", "sample.jsonl"), `${JSON.stringify({ type: "message", message: { role: "user", content: "alpha evidence" } })}\n`);
    const ctx = await pamServiceContext();
    const result = await sessionFindService(ctx, { root: join(root, "sessions"), query: "alpha", record: true }, { logDir: join(root, "logs") });
    const events = await new ImprovementKitStore(process.env.IMPROVEMENT_KIT_STORE_DIR).readEvents();
    expect(result.results).toHaveLength(1);
    expect(events.some(event => event.type === "feedback.session_search.recorded")).toBe(true);
  });

  test("pam_record_insight records PAM feedback without creating MeshStore annotations", async () => {
    const tools: Record<string, any> = {};
    registerGovernanceTools({ registerTool: (tool: any) => { tools[tool.name] = tool; } } as any);
    const ctx = await pamServiceContext();
    const result = await tools.pam_record_insight.execute("tc", { kind: "annotation", text: "annotate this", severity: "warn" }, undefined, undefined, ctx);
    const kitState = await new ImprovementKitStore(process.env.IMPROVEMENT_KIT_STORE_DIR).load();
    expect(result.content[0].text).toContain("Recorded PAM annotation feedback");
    expect(Object.values(kitState.feedbackRecords)[0].category).toBe("annotation");
    expect("annotations" in await ctx.store.load()).toBe(false);
  });

  test("learning services delegate candidate/proposal lifecycle to Improvement Kit", async () => {
    const auditPath = join(root, "audit.json");
    await writeFile(auditPath, JSON.stringify({ artifactId: "audit-1", gapCandidates: [{ gapId: "g1", severity: "warn", message: "schema drift" }] }));
    const ctx = await pamServiceContext();
    const enqueued = await enqueueLearningsService(ctx, [auditPath], join(root, "artifacts"));
    const listed = await listLearningCandidatesService(ctx);
    const proposal = await createLearningProposalService(ctx, enqueued.candidates[0].candidateId, join(root, "artifacts"));
    const approved = await transitionLearningProposalService(ctx, proposal.proposal.proposalId, "approve", { reviewer: "tester", note: "safe" });
    const kitState = await new ImprovementKitStore(process.env.IMPROVEMENT_KIT_STORE_DIR).load();
    expect(listed).toHaveLength(1);
    const pamState = await ctx.store.load();
    expect(Object.keys(kitState.candidates)).toHaveLength(1);
    expect(Object.values(kitState.proposals)[0].lifecycle).toBe("approved");
    expect("learningCandidates" in pamState).toBe(false);
    expect("learningProposals" in pamState).toBe(false);
    expect(approved.lifecycle).toBe("approved");
  });
});
