import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DomainRegistry } from "@oneopane/shared/improvement";
import { FeedbackService } from "@oneopane/shared/improvement";
import { ImprovementsService } from "@oneopane/shared/improvement";
import { ImprovementKitStore } from "@oneopane/shared/storage";

async function service() {
  const root = await mkdtemp(join(tmpdir(), "improvement-kit-feedback-test-"));
  const store = new ImprovementKitStore(join(root, "store"));
  const domains = new DomainRegistry(store);
  domains.ensureGeneralDomain();
  return { store, domains, feedback: new FeedbackService(store, domains) };
}

describe("feedback service", () => {
  test("records and reloads a note", async () => {
    const { store, feedback } = await service();
    const record = await feedback.record({ body: "hello", labels: ["a", "a"] });
    expect(record.domain).toBe("general");
    expect(record.labels).toEqual(["a"]);
    expect((await store.load()).feedbackRecords[record.id]?.body).toBe("hello");
  });

  test("records domain-specific categories and lists by filters", async () => {
    const { domains, feedback } = await service();
    await domains.register({ id: "websearch", displayName: "Web Search", categories: [{ id: "freshness", label: "Freshness", kind: "issue" }] });
    const first = await feedback.record({ domain: "websearch", category: "freshness", body: "stale result" });
    await feedback.record({ domain: "general", body: "other" });
    expect(first.kind).toBe("issue");
    expect((await feedback.list({ domain: "websearch" })).map(r => r.id)).toEqual([first.id]);
    expect((await feedback.list({ category: "freshness" })).map(r => r.id)).toEqual([first.id]);
  });

  test("domain hooks can derive persisted improvement candidates", async () => {
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-feedback-derive-test-"));
    const store = new ImprovementKitStore(join(root, "store"));
    const domains = new DomainRegistry(store);
    const improvements = new ImprovementsService(store);
    const feedback = new FeedbackService(store, domains, { upsertCandidate: input => improvements.upsertCandidate(input) });
    await domains.register({
      id: "websearch",
      displayName: "Web Search",
      categories: [{ id: "issue", label: "Issue", kind: "issue" }],
      hooks: {
        deriveCandidates: record => [{
          dedupeKey: `feedback:${record.id}`,
          severity: record.severity,
          proposedChange: { targetType: "docs", summary: record.body }
        }]
      }
    });

    const record = await feedback.record({ domain: "websearch", category: "issue", body: "document search freshness", evidence: [{ kind: "text", text: "observed" }] });
    const candidates = await improvements.listCandidates({ domain: "websearch" });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].dedupeKey).toBe(`feedback:${record.id}`);
    expect(candidates[0].evidence).toContainEqual({ kind: "ref", ref: `feedback:${record.id}` });
  });

  test("unknown domains are auto-created and records resolve", async () => {
    const { domains, feedback } = await service();
    const record = await feedback.record({ domain: "unknown-ext", body: "note" });
    expect(domains.get("unknown-ext")?.autoDiscovered).toBe(true);
    const resolved = await feedback.resolve(record.id, { note: "done" });
    expect(resolved.status).toBe("resolved");
    expect(resolved.labels).toContain("resolved:done");
  });
});
