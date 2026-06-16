import { authenticateBridgeRequest, authResponse, generatePairingToken, isPlausiblePairingToken } from "./auth";
import {
  BRIDGE_CAPABILITIES,
  LOGSEQ_BRIDGE_PROTOCOL_VERSION,
  capabilitiesEvent,
  decodeBridgeMessage,
  failure,
  request as buildRequest,
  serializeBounded,
  type BridgeCapability,
  type BridgeMessage,
  type BridgeRequest,
  type JsonObject,
} from "./protocol";
import type { LogseqBridgeStatus } from "./client";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

type BunLike = {
  serve(options: Record<string, unknown>): { port: number; stop(force?: boolean): void };
};

type BunWebSocket = {
  send(message: string): void;
  close(code?: number, reason?: string): void;
};

export interface StartLogseqBridgeServerOptions {
  host?: string;
  port?: number;
  token?: string;
  capabilities?: BridgeCapability[];
  startedAt?: string;
  requestTimeoutMs?: number;
}

export interface LogseqBridgeServerHandle {
  server: { stop(force?: boolean): void };
  endpoint: string;
  token: string;
  status(): LogseqBridgeStatus & { running: boolean; protocolVersion: typeof LOGSEQ_BRIDGE_PROTOCOL_VERSION; startedAt: string; requestsHandled: number };
  request<T = unknown>(method: string, params?: JsonObject, timeoutMs?: number): Promise<T>;
  close(): Promise<void>;
}

type PendingRequest = { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> };

type PluginConnection = {
  socket: BunWebSocket;
  authenticated: boolean;
  plugin?: { id?: string; version?: string };
  capabilities: BridgeCapability[];
};

export async function startLogseqBridgeServer(options: StartLogseqBridgeServerOptions = {}): Promise<LogseqBridgeServerHandle> {
  const bun = (globalThis as unknown as { Bun?: BunLike }).Bun;
  if (!bun?.serve) throw new Error("Logseq live bridge WebSocket server requires the Bun runtime.");

  const host = options.host ?? "127.0.0.1";
  assertLoopbackHost(host);
  const token = options.token ?? generatePairingToken();
  if (!isPlausiblePairingToken(token)) throw new Error("Logseq bridge token must be a URL-safe high-entropy pairing token.");
  const startedAt = options.startedAt ?? new Date().toISOString();
  const requestTimeoutMs = options.requestTimeoutMs ?? 5_000;
  let active: PluginConnection | undefined;
  let requestsHandled = 0;
  let nextId = 1;
  const pending = new Map<string, PendingRequest>();

  const server = bun.serve({
    hostname: host,
    port: options.port ?? 0,
    fetch(req: Request, srv: { upgrade(req: Request): boolean }) {
      const url = new URL(req.url);
      if (url.pathname === "/v1/bridge" && srv.upgrade(req)) return undefined;
      return new Response("Logseq bridge requires WebSocket at /v1/bridge.\n", { status: 426 });
    },
    websocket: {
      open(socket: BunWebSocket) {
        active?.socket.close(1000, "replaced by newer plugin connection");
        active = { socket, authenticated: false, capabilities: [] };
      },
      message(socket: BunWebSocket, message: string | ArrayBuffer | Uint8Array) {
        if (!active || active.socket !== socket) return;
        handleTextMessage(active, typeof message === "string" ? message : new TextDecoder().decode(message));
      },
      close(socket: BunWebSocket) {
        if (active?.socket === socket) active = undefined;
        rejectAllPending(pending, new Error("Logseq bridge plugin disconnected."));
      },
    },
  });

  const endpoint = `ws://${host}:${server.port}/v1/bridge`;

  function status() {
    return {
      running: true,
      connected: Boolean(active?.authenticated),
      authenticated: Boolean(active?.authenticated),
      protocolVersion: LOGSEQ_BRIDGE_PROTOCOL_VERSION,
      endpoint,
      host,
      port: server.port,
      capabilities: active?.capabilities ?? [],
      plugin: active?.plugin,
      startedAt,
      requestsHandled,
      reason: active?.authenticated ? undefined : "waiting for authenticated Logseq plugin connection",
    };
  }

  function handleTextMessage(connection: PluginConnection, raw: string) {
    let message: BridgeMessage;
    try { message = decodeBridgeMessage(raw); }
    catch (error) {
      sendJson(connection.socket, failure("invalid", "protocol.invalid", error instanceof Error ? error.message : String(error)));
      return;
    }

    if ("method" in message) {
      if (!connection.authenticated) {
        const auth = authenticateBridgeRequest(message as BridgeRequest, token);
        if (auth.ok) {
          connection.authenticated = true;
          connection.plugin = { id: auth.plugin.pluginId, version: auth.plugin.pluginVersion };
          sendJson(connection.socket, authResponse(message.id, auth));
          sendJson(connection.socket, capabilitiesEvent(options.capabilities ?? [...BRIDGE_CAPABILITIES]));
        } else {
          sendJson(connection.socket, authResponse(message.id, auth));
          connection.socket.close(1008, "authentication failed");
        }
        return;
      }
      sendJson(connection.socket, failure(message.id, "protocol.unsupported", "Pi bridge host does not accept plugin-initiated requests after authentication."));
      return;
    }

    if ("event" in message) {
      if (message.event === "capabilities" && Array.isArray(message.params?.capabilities)) {
        connection.capabilities = message.params.capabilities.filter((item): item is BridgeCapability => typeof item === "string" && (BRIDGE_CAPABILITIES as readonly string[]).includes(item));
      }
      return;
    }

    const pendingRequest = pending.get(message.id);
    if (!pendingRequest) return;
    pending.delete(message.id);
    clearTimeout(pendingRequest.timer);
    requestsHandled += 1;
    if ("error" in message) pendingRequest.reject(new Error(message.error.message));
    else pendingRequest.resolve(message.result);
  }

  return {
    server,
    endpoint,
    token,
    status,
    request<T = unknown>(method: string, params: JsonObject = {}, timeoutMs = requestTimeoutMs): Promise<T> {
      if (!active?.authenticated) throw new Error("Logseq bridge has no authenticated plugin connection.");
      const id = `req-${nextId++}`;
      const message = buildRequest(id, method as never, serializeBounded(params).value as JsonObject);
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Logseq bridge request timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
        sendJson(active!.socket, message);
      });
    },
    close: async () => {
      active?.socket.close(1000, "bridge stopped");
      active = undefined;
      rejectAllPending(pending, new Error("Logseq bridge stopped."));
      server.stop(true);
    },
  };
}

export function assertLoopbackHost(host: string): void {
  if (!LOOPBACK_HOSTS.has(host)) throw new Error(`Logseq bridge must bind to localhost/loopback only, got: ${host}`);
}

function sendJson(socket: BunWebSocket, message: BridgeMessage): void {
  socket.send(JSON.stringify(message));
}

function rejectAllPending(pending: Map<string, PendingRequest>, error: Error): void {
  for (const [, item] of pending) {
    clearTimeout(item.timer);
    item.reject(error);
  }
  pending.clear();
}
