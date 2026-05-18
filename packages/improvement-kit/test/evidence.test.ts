import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DomainRegistry } from "@oneopane/shared/improvement";
import { linkEvidence, normalizeEvidenceRef } from "@oneopane/shared/improvement";
import { FeedbackService } from "@oneopane/shared/improvement";
import { ImprovementKitStore } from "@oneopane/shared/storage";

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "improvement-kit-evidence-test-"));
  const store = new ImprovementKitStore(join(root, "store"));
  const domains = new DomainRegistry(store);
  domains.ensureGeneralDomain();
  return { store, feedback: new FeedbackService(store, domains) };
}

describe("evidence refs", () => {
  test("normalizes common string refs", () => {
    expect(normalizeEvidenceRef("https://example.com")).toEqual({ kind: "url", url: "https://example.com" });
    expect(normalizeEvidenceRef("file:src/a.ts:3-5")).toEqual({ kind: "file", path: "src/a.ts", lineStart: 3, lineEnd: 5 });
    expect(normalizeEvidenceRef("session:abc")).toEqual({ kind: "session", ref: "abc" });
  });

  test("links and dedupes file evidence to feedback", async () => {
    const { store, feedback } = await setup();
    const record = await feedback.record({ body: "needs evidence" });
    await linkEvidence(store, { feedbackId: record.id, evidence: ["file:src/a.ts:3", "file:src/a.ts:3"] });
    const reloaded = (await store.load()).feedbackRecords[record.id];
    expect(reloaded.evidence).toHaveLength(1);
    expect(reloaded.evidence[0]).toMatchObject({ kind: "file", path: "src/a.ts", lineStart: 3 });
    expect((await store.replay()).feedbackRecords[record.id].evidence).toHaveLength(1);
  });
});
