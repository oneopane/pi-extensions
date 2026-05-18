import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverExtensionDomains } from "../src/domains/autodiscovery";
import { DomainRegistry } from "@oneopane/shared/improvement";
import { ImprovementKitStore } from "@oneopane/shared/storage";

async function registry(): Promise<DomainRegistry> {
  const root = await mkdtemp(join(tmpdir(), "improvement-kit-autodiscovery-test-"));
  return new DomainRegistry(new ImprovementKitStore(join(root, "store")));
}

describe("domain autodiscovery", () => {
  test("creates placeholder domains for extension commands and tools", async () => {
    const domains = await registry();
    const pi = {
      getCommands: () => [{ name: "search", source: "extension", sourceInfo: { source: "websearch.ts", path: "/x/websearch.ts" } }],
      getAllTools: () => [{ name: "web_search", sourceInfo: { source: "websearch.ts", path: "/x/websearch.ts" } }, { name: "read", sourceInfo: { source: "builtin" } }]
    };
    discoverExtensionDomains(pi as any, domains);
    const domain = domains.get("websearch");
    expect(domain?.autoDiscovered).toBe(true);
    expect(domain?.targetTypes.map(t => t.type)).toContain("command:search");
    expect(domain?.targetTypes.map(t => t.type)).toContain("tool:web_search");
  });

  test("explicit registration overrides placeholder auto-discovered flag", async () => {
    const domains = await registry();
    discoverExtensionDomains({ getCommands: () => [{ name: "search", source: "extension", sourceInfo: { source: "websearch.ts" } }], getAllTools: () => [] } as any, domains);
    domains.registerSync({ id: "websearch", displayName: "Web Search", categories: [{ id: "freshness", label: "Freshness" }] });
    expect(domains.get("websearch")?.autoDiscovered).toBe(false);
    expect(domains.get("websearch")?.categories.map(c => c.id)).toContain("freshness");
  });
});
