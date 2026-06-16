import { describe, expect, test } from "bun:test";
import registerLogseqExtension from "../index";
import type { LogseqBridgeClient, LogseqBridgeStatus } from "../src/bridge/client";
import { registerLiveTools } from "../src/tools/liveTools";

class FakeBridge implements LogseqBridgeClient {
  calls: Array<{ method: string; params?: Record<string, unknown> }> = [];

  constructor(
    private readonly bridgeStatus: LogseqBridgeStatus,
    private readonly responses: Record<string, unknown> = {},
    private readonly errors: Record<string, Error> = {},
  ) {}

  async status() {
    return this.bridgeStatus;
  }

  async request<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    this.calls.push({ method, params });
    const error = this.errors[method];
    if (error) throw error;
    return this.responses[method] as T;
  }
}

function collectLiveTools(bridge: LogseqBridgeClient) {
  const tools = new Map<string, any>();
  registerLiveTools({ registerTool(tool: any) { tools.set(tool.name, tool); } } as any, { bridge });
  return tools;
}

describe("Logseq live tools", () => {
  test("registers live bridge tools without removing Phase 1 tools", () => {
    const tools: Array<{ name: string }> = [];
    registerLogseqExtension({ registerTool(tool: { name: string }) { tools.push(tool); }, registerCommand() {} } as any);
    const names = tools.map((tool) => tool.name);
    expect(names).toContain("logseq_graph_info");
    expect(names).toContain("logseq_append_to_page");
    expect(names).toContain("logseq_bridge_status");
    expect(names).toContain("logseq_current_context");
    expect(names).toContain("logseq_datascript_query");
    expect(names).toContain("logseq_live_insert_block");
    expect(names).toContain("logseq_live_update_block");
  });

  test("reports disconnected bridge status", async () => {
    const bridge = new FakeBridge({ connected: false, authenticated: false, capabilities: [], reason: "plugin absent" });
    const result = await collectLiveTools(bridge).get("logseq_bridge_status").execute("id", {});
    expect(result.content[0].text).toContain("disconnected");
    expect(result.details.bridgeConnected).toBe(false);
    expect(result.details.status.reason).toBe("plugin absent");
  });

  test("fails live context clearly when disconnected", async () => {
    const bridge = new FakeBridge({ connected: false, authenticated: false, capabilities: [], reason: "plugin absent" });
    await expect(collectLiveTools(bridge).get("logseq_current_context").execute("id", {})).rejects.toThrow("disconnected: plugin absent");
  });

  test("reads current context through the fake bridge", async () => {
    const bridge = new FakeBridge(
      { connected: true, authenticated: true, capabilities: ["current-context"] },
      { "context.current": { page: { name: "Home" }, block: { uuid: "abc", content: "hello" } } },
    );
    const result = await collectLiveTools(bridge).get("logseq_current_context").execute("id", { includePageBlocks: true });
    expect(result.content[0].text).toContain('"Home"');
    expect(result.details.source).toBe("live-bridge");
    expect(bridge.calls).toEqual([{ method: "context.current", params: { includePageBlocks: true } }]);
  });

  test("surfaces structured bridge errors", async () => {
    const bridge = new FakeBridge(
      { connected: true, authenticated: true, capabilities: ["datascript-query"] },
      {},
      { "datascript.query": new Error("bridge query failed: invalid query") },
    );
    await expect(collectLiveTools(bridge).get("logseq_datascript_query").execute("id", { query: "[:find ?b]" })).rejects.toThrow("bridge query failed");
  });

  test("truncates large DataScript query results", async () => {
    const bridge = new FakeBridge(
      { connected: true, authenticated: true, capabilities: ["datascript-query"] },
      { "datascript.query": { rows: ["x".repeat(5000)] } },
    );
    const result = await collectLiveTools(bridge).get("logseq_datascript_query").execute("id", { query: "[:find ?b]", maxChars: 1000 });
    expect(result.details.truncated).toBe(true);
    expect(result.details.omittedChars).toBeGreaterThan(0);
    expect(result.content[0].text).toContain("truncated");
  });

  test("live insert and update require editor-write and call narrow methods", async () => {
    const bridge = new FakeBridge(
      { connected: true, authenticated: true, capabilities: ["editor-write"] },
      { "editor.insertBlock": { uuid: "new" }, "editor.updateBlock": { uuid: "old" } },
    );
    const tools = collectLiveTools(bridge);
    await tools.get("logseq_live_insert_block").execute("id", { parentBlockUuid: "parent", content: "child" });
    await tools.get("logseq_live_update_block").execute("id", { blockUuid: "old", content: "updated" });
    expect(bridge.calls.map((call) => call.method)).toEqual(["editor.insertBlock", "editor.updateBlock"]);
  });
});
