import { describe, expect, test } from "bun:test";
import {
  BridgeProtocolError,
  capabilitiesEvent,
  decodeBridgeMessage,
  encodeBridgeMessage,
  event,
  failure,
  parseBridgeMessage,
  request,
  serializeBounded,
  success,
  type BridgeMessage,
  type BridgeRequest,
  type BridgeResponse,
} from "../src/bridge/protocol";

class FakeEndpoint {
  inbox: BridgeMessage[] = [];
  peer?: FakeEndpoint;

  send(message: BridgeMessage) {
    if (!this.peer) throw new Error("fake endpoint is disconnected");
    this.peer.inbox.push(decodeBridgeMessage(encodeBridgeMessage(message)));
  }

  receive<T extends BridgeMessage = BridgeMessage>(): T {
    const message = this.inbox.shift();
    if (!message) throw new Error("fake endpoint inbox is empty");
    return message as T;
  }
}

function fakePair() {
  const client = new FakeEndpoint();
  const server = new FakeEndpoint();
  client.peer = server;
  server.peer = client;
  return { client, server };
}

describe("Logseq bridge protocol", () => {
  test("round-trips request, response, and event envelopes through a fake transport", () => {
    const { client, server } = fakePair();

    client.send(request("req-1", "context.current", {}));
    const inbound = server.receive<BridgeRequest>();
    expect(inbound).toEqual({ version: 1, id: "req-1", method: "context.current", params: {} });

    server.send(success(inbound.id, { page: "Home" }));
    expect(client.receive<BridgeResponse>()).toEqual({ version: 1, id: "req-1", result: { page: "Home" } });

    server.send(capabilitiesEvent(["current-context", "editor-read"]));
    expect(client.receive()).toEqual({
      version: 1,
      event: "capabilities",
      params: { capabilities: ["current-context", "editor-read"] },
    });
  });

  test("parses structured errors", () => {
    expect(failure("req-2", "method.failed", "Boom", { retryable: false })).toEqual({
      version: 1,
      id: "req-2",
      error: { code: "method.failed", message: "Boom", data: { retryable: false } },
    });
  });

  test("rejects malformed protocol messages fail-closed", () => {
    const badMessages: unknown[] = [
      null,
      { version: 2, id: "req-1", method: "context.current" },
      { version: 1, id: "", method: "context.current" },
      { version: 1, id: "req-1", method: "unknown.method" },
      { version: 1, id: "req-1", result: {}, error: { code: "x", message: "y" } },
      { version: 1, event: "capabilities", params: [] },
      { version: 1, event: "unknown" },
      { version: 1, id: "req-1", method: "context.current", extra: true },
      { version: 1, id: "req-1", result: Number.NaN },
    ];

    for (const message of badMessages) {
      expect(() => parseBridgeMessage(message)).toThrow(BridgeProtocolError);
    }
  });

  test("rejects ambiguous envelopes", () => {
    expect(() => parseBridgeMessage({ version: 1, id: "req-1", method: "context.current", event: "heartbeat" })).toThrow(
      BridgeProtocolError,
    );
    expect(() => parseBridgeMessage({ version: 1, id: "req-1" })).toThrow(BridgeProtocolError);
  });

  test("encodes and decodes JSON text", () => {
    const original = event("heartbeat", { now: "fixture-time" });
    expect(decodeBridgeMessage(encodeBridgeMessage(original))).toEqual(original);
    expect(() => decodeBridgeMessage("not json")).toThrow(BridgeProtocolError);
  });

  test("serializes bounded Logseq-like results deterministically", () => {
    const circular: Record<string, unknown> = { page: "Home", blocks: [{ content: "hello" }, { content: "world" }] };
    circular.self = circular;

    const result = serializeBounded(circular, { maxArrayItems: 1, maxObjectKeys: 3, maxStringLength: 4, maxBytes: 10_000 });

    expect(result.truncated).toBe(true);
    expect(result.value).toEqual({ page: "Home", blocks: [{ content: "hell…" }], self: "[Circular]" });
    expect(result.warnings).toContain("$ .blocks array truncated to 1 items.");
    expect(result.warnings).toContain("$ .self contained a circular reference.");
  });

  test("caps oversized serialized payloads", () => {
    const result = serializeBounded({ text: "abcdef" }, { maxBytes: 12 });
    expect(result.truncated).toBe(true);
    expect(result.value).toEqual({ truncated: true, preview: expect.stringContaining("…") });
  });
});
