import { describe, expect, test } from "bun:test";
import { buildAuthRequest } from "../src/bridge/auth";
import { LogseqBridgeService } from "../src/bridge/service";
import { assertLoopbackHost, startLogseqBridgeServer } from "../src/bridge/server";
import { capabilitiesEvent, decodeBridgeMessage, success } from "../src/bridge/protocol";

const TOKEN = "T".repeat(32);

describe("Logseq bridge WebSocket server/service", () => {
  test("does not run until explicitly started and stops cleanly", async () => {
    const service = new LogseqBridgeService();
    expect(service.status()).toMatchObject({ running: false, connected: false, requestsHandled: 0 });

    const started = await service.start({ token: TOKEN });
    expect(started.endpoint.startsWith("ws://127.0.0.1:")).toBe(true);
    expect(started.status).toMatchObject({ running: true, connected: false, authenticated: false, requestsHandled: 0 });

    const stopped = await service.stop();
    expect(stopped.running).toBe(false);
    expect(service.status().running).toBe(false);
  });

  test("binds localhost only and rejects weak explicit tokens", async () => {
    expect(() => assertLoopbackHost("127.0.0.1")).not.toThrow();
    expect(() => assertLoopbackHost("localhost")).not.toThrow();
    expect(() => assertLoopbackHost("0.0.0.0")).toThrow("localhost/loopback only");
    await expect(startLogseqBridgeServer({ token: "short" })).rejects.toThrow("high-entropy pairing token");
  });

  test("authenticates plugin before reporting connected capabilities", async () => {
    const handle = await startLogseqBridgeServer({ token: TOKEN });
    const socket = new (globalThis as any).WebSocket(handle.endpoint) as any;
    try {
      await waitForOpen(socket);
      socket.send(JSON.stringify(buildAuthRequest("auth-1", TOKEN, { pluginId: "pi-bridge", pluginVersion: "test" })));
      socket.send(JSON.stringify(capabilitiesEvent(["current-context", "datascript-query"])));
      await waitForMessage(socket, (raw) => raw.includes("authenticated"));
      await waitUntil(() => handle.status().connected);
      expect(handle.status()).toMatchObject({ connected: true, authenticated: true, plugin: { id: "pi-bridge", version: "test" } });
      expect(handle.status().capabilities).toContain("current-context");
    } finally {
      socket.close();
      await handle.close();
    }
  });

  test("routes host requests over the authenticated WebSocket plugin", async () => {
    const service = new LogseqBridgeService();
    const started = await service.start({ token: TOKEN });
    const socket = new (globalThis as any).WebSocket(started.endpoint) as any;
    try {
      await waitForOpen(socket);
      socket.addEventListener("message", (event: any) => {
        const message = decodeBridgeMessage(String(event.data));
        if ("method" in message && message.method === "context.current") {
          socket.send(JSON.stringify(success(message.id, { page: "Home", echo: message.params ?? {} })));
        }
      });
      socket.send(JSON.stringify(buildAuthRequest("auth-1", TOKEN)));
      socket.send(JSON.stringify(capabilitiesEvent(["current-context"] as const)));
      await waitUntil(() => service.status().connected);

      await expect(service.request("context.current", { includePageBlocks: false })).resolves.toEqual({ page: "Home", echo: { includePageBlocks: false } });
      expect(service.status().requestsHandled).toBe(1);
    } finally {
      socket.close();
      await service.stop();
    }
  });
});

function waitForOpen(socket: any): Promise<void> {
  if (socket.readyState === (globalThis as any).WebSocket.OPEN) return Promise.resolve();
  return new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", () => reject(new Error("WebSocket failed to open")), { once: true });
  });
}

function waitForMessage(socket: any, predicate: (raw: string) => boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for message")), 1_000);
    socket.addEventListener("message", (event: any) => {
      const raw = String(event.data);
      if (!predicate(raw)) return;
      clearTimeout(timer);
      resolve(raw);
    });
  });
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let index = 0; index < 20; index += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("condition was not met");
}
