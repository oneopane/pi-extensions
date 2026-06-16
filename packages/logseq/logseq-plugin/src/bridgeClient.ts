export const LOGSEQ_BRIDGE_PROTOCOL_VERSION = 1;

export const LOGSEQ_BRIDGE_CAPABILITIES = [
  "current-context",
  "editor-read",
  "editor-write",
  "datascript-query",
] as const;

export type BridgeCapability = (typeof LOGSEQ_BRIDGE_CAPABILITIES)[number];

type JsonObject = Record<string, unknown>;

export type BridgeEnvelope = {
  version: 1;
  id?: string;
  method?: string;
  params?: JsonObject;
  result?: unknown;
  error?: { code: string; message: string; data?: unknown };
  event?: string;
};

export type BridgeClientOptions = {
  url: string;
  token: string;
  logseq: LogseqApi;
  WebSocketImpl?: typeof WebSocket;
  reconnect?: boolean;
  reconnectDelayMs?: number;
  maxSerializedBytes?: number;
  onStatus?: (status: string) => void;
};

export type LogseqApi = {
  App: {
    getCurrentGraph(): Promise<unknown> | unknown;
    getCurrentGraphConfigs?(): Promise<unknown> | unknown;
  };
  Editor: {
    getCurrentPage(): Promise<unknown> | unknown;
    getCurrentBlock(): Promise<unknown> | unknown;
    getSelectedBlocks(): Promise<unknown> | unknown;
    checkEditing(): Promise<unknown> | unknown;
    getEditingBlockContent(): Promise<unknown> | unknown;
    getCurrentPageBlocksTree?(): Promise<unknown> | unknown;
    insertBlock(parentBlockUuid: string, content: string, opts?: JsonObject): Promise<unknown> | unknown;
    appendBlockInPage(pageName: string, content: string, opts?: JsonObject): Promise<unknown> | unknown;
    updateBlock(blockUuid: string, content: string): Promise<unknown> | unknown;
  };
  DB: {
    datascriptQuery(query: string, ...inputs: unknown[]): Promise<unknown> | unknown;
  };
};

export function createLogseqBridgeClient(options: BridgeClientOptions) {
  let socket: WebSocket | null = null;
  let stopped = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  const WebSocketCtor = options.WebSocketImpl ?? WebSocket;
  const reconnectDelayMs = options.reconnectDelayMs ?? 1_000;

  function send(envelope: BridgeEnvelope) {
    if (!socket || socket.readyState !== WebSocketCtor.OPEN) return false;
    socket.send(JSON.stringify(envelope));
    return true;
  }

  function scheduleReconnect() {
    if (stopped || options.reconnect === false || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, reconnectDelayMs);
  }

  function connect() {
    if (!options.token || typeof options.token !== "string") {
      options.onStatus?.("missing-token");
      return;
    }

    socket = new WebSocketCtor(options.url) as WebSocket;
    options.onStatus?.("connecting");

    socket.addEventListener("open", () => {
      options.onStatus?.("connected");
      send({
        version: 1,
        id: "auth-1",
        method: "bridge.authenticate",
        params: { token: options.token, pluginId: "pi-bridge", pluginVersion: "0.0.0" },
      });
      send({
        version: 1,
        event: "capabilities",
        params: {
          capabilities: [...LOGSEQ_BRIDGE_CAPABILITIES],
          client: { name: "pi-logseq-bridge", protocolVersion: LOGSEQ_BRIDGE_PROTOCOL_VERSION },
        },
      });
    });

    socket.addEventListener("message", (event) => {
      void handleHostMessage(String(event.data), options.logseq, (response) => send(response), {
        maxSerializedBytes: options.maxSerializedBytes,
      });
    });

    socket.addEventListener("close", () => {
      options.onStatus?.("disconnected");
      scheduleReconnect();
    });

    socket.addEventListener("error", () => {
      options.onStatus?.("error");
    });
  }

  return {
    start() {
      stopped = false;
      connect();
    },
    stop() {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      socket?.close();
      socket = null;
    },
    getSocket() {
      return socket;
    },
  };
}

export async function handleHostMessage(
  raw: string,
  logseq: LogseqApi,
  send: (envelope: BridgeEnvelope) => void,
  opts: { maxSerializedBytes?: number } = {},
): Promise<void> {
  let request: BridgeEnvelope;
  try {
    request = JSON.parse(raw) as BridgeEnvelope;
  } catch {
    send(errorEnvelope(undefined, "parse-error", "Message is not valid JSON"));
    return;
  }

  if (request.version !== 1 || !request.id || typeof request.method !== "string") {
    send(errorEnvelope(request.id, "invalid-request", "Expected a version 1 request with id and method"));
    return;
  }

  try {
    const result = await dispatchLogseqRequest(request.method, request.params ?? {}, logseq);
    send({ version: 1, id: request.id, result: serializeForBridge(result, opts.maxSerializedBytes) });
  } catch (error) {
    send(errorEnvelope(request.id, "method-error", error instanceof Error ? error.message : String(error)));
  }
}

export async function dispatchLogseqRequest(method: string, params: JsonObject, logseq: LogseqApi): Promise<unknown> {
  switch (method) {
    case "context.current": {
      const [graph, graphConfigs, page, block, selectedBlocks, editing, editingBlockContent, pageBlocksTree] = await Promise.all([
        logseq.App.getCurrentGraph(),
        logseq.App.getCurrentGraphConfigs?.(),
        logseq.Editor.getCurrentPage(),
        logseq.Editor.getCurrentBlock(),
        logseq.Editor.getSelectedBlocks(),
        logseq.Editor.checkEditing(),
        logseq.Editor.getEditingBlockContent(),
        logseq.Editor.getCurrentPageBlocksTree?.(),
      ]);
      return { graph, graphConfigs, page, block, selectedBlocks, editing, editingBlockContent, pageBlocksTree };
    }
    case "datascript.query": {
      const query = requireString(params.query, "query");
      const inputs = Array.isArray(params.inputs) ? params.inputs : [];
      return logseq.DB.datascriptQuery(query, ...inputs);
    }
    case "editor.insertBlock": {
      return logseq.Editor.insertBlock(
        requireString(params.parentBlockUuid, "parentBlockUuid"),
        requireString(params.content, "content"),
        editorOptions(params),
      );
    }
    case "editor.appendBlockInPage": {
      return logseq.Editor.appendBlockInPage(
        requireString(params.pageName ?? params.page, "pageName"),
        requireString(params.content, "content"),
        editorOptions(params),
      );
    }
    case "editor.updateBlock": {
      return logseq.Editor.updateBlock(requireString(params.blockUuid, "blockUuid"), requireString(params.content, "content"));
    }
    default:
      throw new Error(`Unsupported bridge method: ${method}`);
  }
}

export function serializeForBridge(value: unknown, maxBytes = 256_000): unknown {
  const seen = new WeakSet<object>();
  const normalized = normalize(value, seen);
  const json = JSON.stringify(normalized);
  if (json.length <= maxBytes) return normalized;
  return {
    truncated: true,
    byteLength: json.length,
    preview: json.slice(0, Math.max(0, maxBytes)),
  };
}

function normalize(value: unknown, seen: WeakSet<object>): unknown {
  if (value == null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol" || typeof value === "undefined") return String(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => normalize(item, seen));
  if (typeof value === "object") {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    const out: JsonObject = {};
    for (const [key, item] of Object.entries(value as JsonObject)) out[key] = normalize(item, seen);
    seen.delete(value);
    return out;
  }
  return String(value);
}

function errorEnvelope(id: string | undefined, code: string, message: string): BridgeEnvelope {
  return { version: 1, id, error: { code, message } };
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`Expected non-empty string param: ${name}`);
  return value;
}

function editorOptions(params: JsonObject): JsonObject | undefined {
  const opts = objectParam(params.opts) ?? {};
  if (typeof params.before === "boolean") opts.before = params.before;
  if (typeof params.sibling === "boolean") opts.sibling = params.sibling;
  return Object.keys(opts).length > 0 ? opts : undefined;
}

function objectParam(value: unknown): JsonObject | undefined {
  if (value == null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Expected opts to be an object");
  return value as JsonObject;
}
