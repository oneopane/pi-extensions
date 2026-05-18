import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ImprovementsService } from "@oneopane/shared/improvement";
import { ImprovementKitStore } from "@oneopane/shared/storage";

async function service() {
  const root = await mkdtemp(join(tmpdir(), "improvement-kit-candidates-test-"));
  const store = new ImprovementKitStore(join(root, "store"));
  return { store, improvements: new ImprovementsService(store) };
}

describe("improvement candidates", () => {
  test("upserts same domain/dedupe key by increasing frequency and deduping evidence", async () => {
    const { store, improvements } = await service();
    const first = await improvements.upsertCandidate({
      domain: "pam",
      dedupeKey: "protocol:foo",
      severity: "warn",
      evidence: [{ kind: "file", path: "a.ts" }],
      proposedChange: { targetType: "protocol", summary: "Improve protocol" }
    });
    const second = await improvements.upsertCandidate({
      domain: "pam",
      dedupeKey: "protocol:foo",
      severity: "critical",
      evidence: [{ kind: "file", path: "a.ts" }, { kind: "url", url: "https://example.com" }],
      proposedChange: { targetType: "protocol", summary: "Improve protocol more" }
    });

    expect(second.id).toBe(first.id);
    expect(second.frequency).toBe(2);
    expect(second.severity).toBe("critical");
    expect(second.priority).toBeGreaterThan(first.priority);
    expect(second.evidence).toHaveLength(2);
    expect((await improvements.listCandidates({ domain: "pam" })).map(c => c.id)).toEqual([first.id]);
    expect((await store.replay()).candidates[first.id].frequency).toBe(2);
  });

  test("same dedupe key in different domains creates different candidates", async () => {
    const { improvements } = await service();
    const a = await improvements.upsertCandidate({ domain: "a", dedupeKey: "same", proposedChange: { targetType: "doc", summary: "A" } });
    const b = await improvements.upsertCandidate({ domain: "b", dedupeKey: "same", proposedChange: { targetType: "doc", summary: "B" } });
    expect(a.id).not.toBe(b.id);
  });
});
