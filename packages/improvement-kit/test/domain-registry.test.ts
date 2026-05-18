import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DomainRegistry } from "@oneopane/shared/improvement";
import { ImprovementKitStore } from "@oneopane/shared/storage";

async function registry(): Promise<DomainRegistry> {
  const root = await mkdtemp(join(tmpdir(), "improvement-kit-domain-test-"));
  return new DomainRegistry(new ImprovementKitStore(join(root, "store")));
}

describe("domain registry", () => {
  test("registers a minimal domain", async () => {
    const domains = await registry();
    const domain = await domains.register({ id: "websearch", displayName: "Web Search" });
    expect(domain.id).toBe("websearch");
    expect(domain.defaultCategory).toBe("note");
    expect((await domains.listPersisted()).map(d => d.id)).toContain("websearch");
  });

  test("hydrates persisted domains for synchronous list/get", async () => {
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-domain-hydrate-test-"));
    const store = new ImprovementKitStore(join(root, "store"));
    const first = new DomainRegistry(store);
    await first.register({ id: "websearch", displayName: "Web Search" });

    const second = new DomainRegistry(new ImprovementKitStore(join(root, "store")));
    expect(second.get("websearch")?.displayName).toBe("Web Search");
    expect(second.list().map(d => d.id)).toContain("websearch");
  });

  test("re-registering merges categories and target types deterministically", async () => {
    const domains = await registry();
    await domains.register({
      id: "websearch",
      displayName: "Web Search",
      categories: [{ id: "freshness", label: "Freshness" }],
      targetTypes: [{ type: "query", label: "Query" }]
    });
    const enriched = await domains.register({
      id: "websearch",
      displayName: "Web Search",
      categories: [
        { id: "relevance", label: "Relevance" },
        { id: "freshness", label: "Freshness", description: "How current the result is" }
      ],
      targetTypes: [{ type: "result", label: "Result" }],
      defaultCategory: "freshness"
    });

    expect(enriched.categories.map(c => c.id)).toEqual(["freshness", "relevance"]);
    expect(enriched.categories.find(c => c.id === "freshness")?.description).toBe("How current the result is");
    expect(enriched.targetTypes.map(t => t.type)).toEqual(["query", "result"]);
    expect(enriched.defaultCategory).toBe("freshness");
  });
});
