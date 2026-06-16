export const LOGSEQ_BRIDGE_PROTOCOL_VERSION = 1 as const;

export const BRIDGE_CAPABILITIES = ["current-context", "editor-read", "editor-write", "datascript-query"] as const;
export type BridgeCapability = (typeof BRIDGE_CAPABILITIES)[number];

export const BRIDGE_METHODS = [
  "bridge.authenticate",
  "context.current",
  "editor.readBlock",
  "editor.insertBlock",
  "editor.appendBlockInPage",
  "editor.updateBlock",
  "datascript.query",
] as const;
export type BridgeMethod = (typeof BRIDGE_METHODS)[number];

export const BRIDGE_EVENTS = ["capabilities", "context.changed", "heartbeat"] as const;
export type BridgeEventName = (typeof BRIDGE_EVENTS)[number];

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export interface BridgeRequest {
  version: typeof LOGSEQ_BRIDGE_PROTOCOL_VERSION;
  id: string;
  method: BridgeMethod;
  params?: JsonObject;
}

export interface BridgeErrorObject {
  code: string;
  message: string;
  data?: JsonValue;
}

export interface BridgeResponseSuccess {
  version: typeof LOGSEQ_BRIDGE_PROTOCOL_VERSION;
  id: string;
  result: JsonValue;
}

export interface BridgeResponseError {
  version: typeof LOGSEQ_BRIDGE_PROTOCOL_VERSION;
  id: string;
  error: BridgeErrorObject;
}

export type BridgeResponse = BridgeResponseSuccess | BridgeResponseError;

export interface BridgeEvent {
  version: typeof LOGSEQ_BRIDGE_PROTOCOL_VERSION;
  event: BridgeEventName;
  params?: JsonObject;
}

export type BridgeMessage = BridgeRequest | BridgeResponse | BridgeEvent;

export class BridgeProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BridgeProtocolError";
  }
}

export interface BoundedSerializationOptions {
  maxDepth?: number;
  maxArrayItems?: number;
  maxObjectKeys?: number;
  maxStringLength?: number;
  maxBytes?: number;
}

export interface BoundedSerializationResult {
  value: JsonValue;
  truncated: boolean;
  warnings: string[];
  bytes: number;
}

const DEFAULT_BOUNDS = {
  maxDepth: 8,
  maxArrayItems: 100,
  maxObjectKeys: 100,
  maxStringLength: 8_000,
  maxBytes: 64_000,
} as const;

const hasOwn = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJsonNumber(value: unknown): value is number {
  return typeof value === "number" && globalThis.Number.isFinite(value);
}

export function isJsonValue(value: unknown): value is JsonValue {
  if (value === null) return true;
  const type = typeof value;
  if (type === "string" || type === "boolean") return true;
  if (isJsonNumber(value)) return true;
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
}

function requireString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new BridgeProtocolError(`${path} must be a non-empty string.`);
  }
  return value;
}

function requireParams(value: unknown, path: string): JsonObject | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || !isJsonValue(value)) {
    throw new BridgeProtocolError(`${path} must be a JSON object.`);
  }
  return value as JsonObject;
}

function assertNoUnknownKeys(value: Record<string, unknown>, allowed: string[], path: string) {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new BridgeProtocolError(`${path} has unknown field(s): ${unknown.join(", ")}.`);
  }
}

function parseVersion(value: Record<string, unknown>) {
  if (value.version !== LOGSEQ_BRIDGE_PROTOCOL_VERSION) {
    throw new BridgeProtocolError(`version must be ${LOGSEQ_BRIDGE_PROTOCOL_VERSION}.`);
  }
}

function parseRequest(value: Record<string, unknown>): BridgeRequest {
  assertNoUnknownKeys(value, ["version", "id", "method", "params"], "request");
  const id = requireString(value.id, "request.id");
  const method = requireString(value.method, "request.method");
  if (!BRIDGE_METHODS.includes(method as BridgeMethod)) {
    throw new BridgeProtocolError(`Unsupported bridge method: ${method}.`);
  }
  return {
    version: LOGSEQ_BRIDGE_PROTOCOL_VERSION,
    id,
    method: method as BridgeMethod,
    params: requireParams(value.params, "request.params"),
  };
}

function parseResponse(value: Record<string, unknown>): BridgeResponse {
  assertNoUnknownKeys(value, ["version", "id", "result", "error"], "response");
  const id = requireString(value.id, "response.id");
  const hasResult = hasOwn(value, "result");
  const hasError = hasOwn(value, "error");
  if (hasResult === hasError) {
    throw new BridgeProtocolError("response must include exactly one of result or error.");
  }
  if (hasResult) {
    if (!isJsonValue(value.result)) {
      throw new BridgeProtocolError("response.result must be JSON serializable.");
    }
    return { version: LOGSEQ_BRIDGE_PROTOCOL_VERSION, id, result: value.result };
  }
  if (!isRecord(value.error)) {
    throw new BridgeProtocolError("response.error must be an object.");
  }
  assertNoUnknownKeys(value.error, ["code", "message", "data"], "response.error");
  const code = requireString(value.error.code, "response.error.code");
  const message = requireString(value.error.message, "response.error.message");
  if (hasOwn(value.error, "data") && !isJsonValue(value.error.data)) {
    throw new BridgeProtocolError("response.error.data must be JSON serializable.");
  }
  return {
    version: LOGSEQ_BRIDGE_PROTOCOL_VERSION,
    id,
    error: { code, message, ...(hasOwn(value.error, "data") ? { data: value.error.data as JsonValue } : {}) },
  };
}

function parseEvent(value: Record<string, unknown>): BridgeEvent {
  assertNoUnknownKeys(value, ["version", "event", "params"], "event");
  const event = requireString(value.event, "event.event");
  if (!BRIDGE_EVENTS.includes(event as BridgeEventName)) {
    throw new BridgeProtocolError(`Unsupported bridge event: ${event}.`);
  }
  return {
    version: LOGSEQ_BRIDGE_PROTOCOL_VERSION,
    event: event as BridgeEventName,
    params: requireParams(value.params, "event.params"),
  };
}

export function parseBridgeMessage(input: unknown): BridgeMessage {
  if (!isRecord(input)) {
    throw new BridgeProtocolError("message must be an object.");
  }
  parseVersion(input);
  const hasMethod = hasOwn(input, "method");
  const hasEvent = hasOwn(input, "event");
  const hasResponseShape = hasOwn(input, "result") || hasOwn(input, "error");
  const shapeCount = [hasMethod, hasEvent, hasResponseShape].filter(Boolean).length;
  if (shapeCount !== 1) {
    throw new BridgeProtocolError("message must be exactly one request, response, or event.");
  }
  if (hasMethod) return parseRequest(input);
  if (hasEvent) return parseEvent(input);
  return parseResponse(input);
}

export function encodeBridgeMessage(message: BridgeMessage): string {
  return JSON.stringify(parseBridgeMessage(message));
}

export function decodeBridgeMessage(text: string): BridgeMessage {
  try {
    return parseBridgeMessage(JSON.parse(text));
  } catch (error) {
    if (error instanceof BridgeProtocolError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new BridgeProtocolError(`message must be valid JSON: ${message}`);
  }
}

export function request(id: string, method: BridgeMethod, params?: JsonObject): BridgeRequest {
  return parseBridgeMessage({ version: LOGSEQ_BRIDGE_PROTOCOL_VERSION, id, method, ...(params === undefined ? {} : { params }) }) as BridgeRequest;
}

export function success(id: string, result: JsonValue): BridgeResponseSuccess {
  return parseBridgeMessage({ version: LOGSEQ_BRIDGE_PROTOCOL_VERSION, id, result }) as BridgeResponseSuccess;
}

export function failure(id: string, code: string, message: string, data?: JsonValue): BridgeResponseError {
  return parseBridgeMessage({
    version: LOGSEQ_BRIDGE_PROTOCOL_VERSION,
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  }) as BridgeResponseError;
}

export function event(eventName: BridgeEventName, params?: JsonObject): BridgeEvent {
  return parseBridgeMessage({ version: LOGSEQ_BRIDGE_PROTOCOL_VERSION, event: eventName, ...(params === undefined ? {} : { params }) }) as BridgeEvent;
}

export function capabilitiesEvent(capabilities: BridgeCapability[]): BridgeEvent {
  for (const capability of capabilities) {
    if (!BRIDGE_CAPABILITIES.includes(capability)) {
      throw new BridgeProtocolError(`Unsupported bridge capability: ${capability}.`);
    }
  }
  return event("capabilities", { capabilities: [...capabilities] });
}

export function serializeBounded(input: unknown, options: BoundedSerializationOptions = {}): BoundedSerializationResult {
  const bounds = {
    maxDepth: options.maxDepth ?? DEFAULT_BOUNDS.maxDepth,
    maxArrayItems: options.maxArrayItems ?? DEFAULT_BOUNDS.maxArrayItems,
    maxObjectKeys: options.maxObjectKeys ?? DEFAULT_BOUNDS.maxObjectKeys,
    maxStringLength: options.maxStringLength ?? DEFAULT_BOUNDS.maxStringLength,
    maxBytes: options.maxBytes ?? DEFAULT_BOUNDS.maxBytes,
  };
  const seen = new WeakSet<object>();
  const warnings: string[] = [];
  let truncated = false;

  const mark = (warning: string) => {
    truncated = true;
    warnings.push(warning);
  };

  const visit = (value: unknown, depth: number, path: string): JsonValue => {
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "string") {
      if (value.length > bounds.maxStringLength) {
        mark(`${path} string truncated to ${bounds.maxStringLength} characters.`);
        return `${value.slice(0, bounds.maxStringLength)}…`;
      }
      return value;
    }
    if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
    if (typeof value === "bigint") return value.toString();
    if (typeof value === "undefined" || typeof value === "function" || typeof value === "symbol") {
      mark(`${path} contained non-JSON value ${typeof value}.`);
      return null;
    }
    if (depth >= bounds.maxDepth) {
      mark(`${path} truncated at depth ${bounds.maxDepth}.`);
      return "[Truncated]";
    }
    if (Array.isArray(value)) {
      const items = value.slice(0, bounds.maxArrayItems).map((item, index) => visit(item, depth + 1, `${path}[${index}]`));
      if (value.length > bounds.maxArrayItems) {
        mark(`${path} array truncated to ${bounds.maxArrayItems} items.`);
      }
      return items;
    }
    if (typeof value === "object") {
      if (seen.has(value)) {
        mark(`${path} contained a circular reference.`);
        return "[Circular]";
      }
      seen.add(value);
      const entries = Object.entries(value as Record<string, unknown>);
      const output: JsonObject = {};
      for (const [key, item] of entries.slice(0, bounds.maxObjectKeys)) {
        output[key] = visit(item, depth + 1, `${path}.${key}`);
      }
      if (entries.length > bounds.maxObjectKeys) {
        mark(`${path} object truncated to ${bounds.maxObjectKeys} keys.`);
      }
      return output;
    }
    return null;
  };

  let value = visit(input, 0, "$ ");
  let json = JSON.stringify(value);
  if (json.length > bounds.maxBytes) {
    truncated = true;
    warnings.push(`serialized value truncated to ${bounds.maxBytes} bytes.`);
    value = { truncated: true, preview: `${json.slice(0, bounds.maxBytes)}…` };
    json = JSON.stringify(value);
  }

  return { value, truncated, warnings, bytes: Buffer.byteLength(json, "utf8") };
}
