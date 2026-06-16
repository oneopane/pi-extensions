import { describe, expect, test } from "bun:test";
import {
  LOGSEQ_BRIDGE_CAPABILITIES,
  createLogseqBridgeClient,
  handleHostMessage,
  serializeForBridge,
  type BridgeEnvelope,
  type LogseqApi,
} from "../logseq-plugin/src/bridgeClient.ts";

class FakeWebSocket extends EventTarget {
  static OPEN = 1;
  readyState = FakeWebSocket.OPEN;
  sent: string[] = [];
  closed = false;

  constructor(readonly url: string) {
    super();
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
    this.readyState = 3;
    this.dispatchEvent(new Event("close"));
  }

  open() {
    this.dispatchEvent(new Event("open"));
  }

  receive(data: string) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

function fakeLogseq(): LogseqApi & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    App: {
      getCurrentGraph() {
        calls.push("logseq.App.getCurrentGraph");
        return { name: "test-graph" };
      },
      getCurrentGraphConfigs() {
        calls.push("logseq.App.getCurrentGraphConfigs");
        return { preferredFormat: "markdown" };
      },
    },
    Editor: {
      getCurrentPage() {
        calls.push("logseq.Editor.getCurrentPage");
        return { name: "Home" };
      },
      getCurrentBlock() {
        calls.push("logseq.Editor.getCurrentBlock");
        return { uuid: "block-1", content: "hello" };
      },
      getSelectedBlocks() {
        calls.push("logseq.Editor.getSelectedBlocks");
        return [{ uuid: "block-2" }];
      },
      checkEditing() {
        calls.push("logseq.Editor.checkEditing");
        return true;
      },
      getEditingBlockContent() {
        calls.push("logseq.Editor.getEditingBlockContent");
        return "hello";
      },
      getCurrentPageBlocksTree() {
        calls.push("logseq.Editor.getCurrentPageBlocksTree");
        return [{ uuid: "block-1", children: [] }];
      },
      insertBlock(parentBlockUuid, content, opts) {
        calls.push("logseq.Editor.insertBlock");
        return { parentBlockUuid, content, opts };
      },
      appendBlockInPage(pageName, content, opts) {
        calls.push("logseq.Editor.appendBlockInPage");
        return { pageName, content, opts };
      },
      updateBlock(blockUuid, content) {
        calls.push("logseq.Editor.updateBlock");
        return { blockUuid, content };
      },
    },
    DB: {
      datascriptQuery(query, ...inputs) {
        calls.push("logseq.DB.datascriptQuery");
        return [{ query, inputs }];
      },
    },
  };
}

function responsesFor(raw: string, logseq = fakeLogseq()) {
  const sent: BridgeEnvelope[] = [];
  return handleHostMessage(raw, logseq, (envelope) => sent.push(envelope)).then(() => sent);
}

describe("Logseq plugin bridge client", () => {
  test("authenticates and advertises capabilities on open", () => {
    const sockets: FakeWebSocket[] = [];
    const client = createLogseqBridgeClient({
      url: "ws://127.0.0.1:52317",
      token: "secret-token",
      logseq: fakeLogseq(),
      WebSocketImpl: class extends FakeWebSocket {
        constructor(url: string) {
          super(url);
          sockets.push(this);
        }
      } as unknown as typeof WebSocket,
      reconnect: false,
    });

    client.start();
    sockets[0]?.open();

    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.url).toBe("ws://127.0.0.1:52317");
    expect(sockets[0]?.sent.map((message) => JSON.parse(message))).toEqual([
      {
        version: 1,
        id: "auth-1",
        method: "bridge.authenticate",
        params: { token: "secret-token", pluginId: "pi-bridge", pluginVersion: "0.0.0" },
      },
      {
        version: 1,
        event: "capabilities",
        params: {
          capabilities: [...LOGSEQ_BRIDGE_CAPABILITIES],
          client: { name: "pi-logseq-bridge", protocolVersion: 1 },
        },
      },
    ]);
  });

  test("does not connect without a pairing token", () => {
    const statuses: string[] = [];
    const client = createLogseqBridgeClient({
      url: "ws://127.0.0.1:52317",
      token: "",
      logseq: fakeLogseq(),
      WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
      onStatus: (status) => statuses.push(status),
    });

    client.start();

    expect(client.getSocket()).toBeNull();
    expect(statuses).toEqual(["missing-token"]);
  });

  test("serves current context with official Logseq plugin API calls", async () => {
    const logseq = fakeLogseq();
    const sent = await responsesFor(JSON.stringify({ version: 1, id: "req-1", method: "context.current", params: {} }), logseq);

    expect(sent[0]?.id).toBe("req-1");
    expect((sent[0]?.result as Record<string, unknown>).page).toEqual({ name: "Home" });
    expect(logseq.calls).toEqual([
      "logseq.App.getCurrentGraph",
      "logseq.App.getCurrentGraphConfigs",
      "logseq.Editor.getCurrentPage",
      "logseq.Editor.getCurrentBlock",
      "logseq.Editor.getSelectedBlocks",
      "logseq.Editor.checkEditing",
      "logseq.Editor.getEditingBlockContent",
      "logseq.Editor.getCurrentPageBlocksTree",
    ]);
  });

  test("serves datascript and editor mutation requests", async () => {
    const logseq = fakeLogseq();
    const sent: BridgeEnvelope[] = [];
    for (const request of [
      { version: 1, id: "q", method: "datascript.query", params: { query: "[:find ?b :where [?b :block/name]]", inputs: ["x"] } },
      { version: 1, id: "i", method: "editor.insertBlock", params: { parentBlockUuid: "p", content: "child", sibling: false } },
      { version: 1, id: "a", method: "editor.appendBlockInPage", params: { page: "Home", content: "tail" } },
      { version: 1, id: "u", method: "editor.updateBlock", params: { blockUuid: "b", content: "updated" } },
    ]) {
      await handleHostMessage(JSON.stringify(request), logseq, (envelope) => sent.push(envelope));
    }

    expect(sent.map((envelope) => envelope.id)).toEqual(["q", "i", "a", "u"]);
    expect(sent.every((envelope) => !envelope.error)).toBe(true);
    expect(logseq.calls).toContain("logseq.DB.datascriptQuery");
    expect(logseq.calls).toContain("logseq.Editor.insertBlock");
    expect(logseq.calls).toContain("logseq.Editor.appendBlockInPage");
    expect(logseq.calls).toContain("logseq.Editor.updateBlock");
  });

  test("rejects malformed and unsupported host requests with structured errors", async () => {
    const malformed = await responsesFor("not json");
    const unsupported = await responsesFor(JSON.stringify({ version: 1, id: "bad", method: "unknown", params: {} }));

    expect(malformed[0]?.error?.code).toBe("parse-error");
    expect(unsupported[0]).toMatchObject({ id: "bad", error: { code: "method-error" } });
  });

  test("serializes circular and oversized values safely", () => {
    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;
    expect(serializeForBridge(circular)).toEqual({ ok: true, self: "[Circular]" });

    const oversized = serializeForBridge({ text: "x".repeat(50) }, 10);
    expect(oversized).toMatchObject({ truncated: true });
  });
});
