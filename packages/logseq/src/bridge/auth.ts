import { randomBytes, timingSafeEqual, createHash } from "node:crypto";
import type { BridgeRequest } from "./protocol";
import { failure, request, success, type BridgeResponse, type JsonObject } from "./protocol";

export const DEFAULT_PAIRING_TOKEN_BYTES = 32;
export const MIN_PAIRING_TOKEN_LENGTH = 32;

export interface AuthenticatedPlugin {
  pluginId?: string;
  pluginVersion?: string;
}

export interface AuthFailure {
  ok: false;
  code: "auth.missing-token" | "auth.invalid-token" | "auth.malformed";
  message: string;
}

export interface AuthSuccess {
  ok: true;
  plugin: AuthenticatedPlugin;
}

export type AuthResult = AuthSuccess | AuthFailure;

function sha256(value: string): Uint8Array<ArrayBuffer> {
  const digest = createHash("sha256").update(value, "utf8").digest();
  const arrayBuffer = new ArrayBuffer(digest.byteLength);
  const view = new Uint8Array(arrayBuffer);
  view.set(digest);
  return view;
}

export function generatePairingToken(bytes = DEFAULT_PAIRING_TOKEN_BYTES): string {
  if (!Number.isInteger(bytes) || bytes < 16) {
    throw new Error("Pairing token must use at least 16 random bytes.");
  }
  return randomBytes(bytes).toString("base64url");
}

export function isPlausiblePairingToken(value: unknown): value is string {
  return typeof value === "string" && value.length >= MIN_PAIRING_TOKEN_LENGTH && /^[A-Za-z0-9_-]+$/.test(value);
}

export function constantTimeTokenEqual(presented: unknown, expected: unknown): boolean {
  if (!isPlausiblePairingToken(presented) || !isPlausiblePairingToken(expected)) return false;
  return timingSafeEqual(new Uint8Array(sha256(presented)), new Uint8Array(sha256(expected)));
}

export function redactToken(token: string): string {
  if (token.length <= 8) return "[redacted]";
  return `${token.slice(0, 4)}…${token.slice(-4)}`;
}

export function buildAuthRequest(id: string, token: string, plugin: AuthenticatedPlugin = {}): BridgeRequest {
  const params: JsonObject = {
    token,
    ...(plugin.pluginId === undefined ? {} : { pluginId: plugin.pluginId }),
    ...(plugin.pluginVersion === undefined ? {} : { pluginVersion: plugin.pluginVersion }),
  };
  return request(id, "bridge.authenticate", params);
}

export function authenticateBridgeRequest(message: BridgeRequest, expectedToken: string): AuthResult {
  if (message.method !== "bridge.authenticate") {
    return { ok: false, code: "auth.malformed", message: "First bridge request must be bridge.authenticate." };
  }

  const token = message.params?.token;
  if (token === undefined) {
    return { ok: false, code: "auth.missing-token", message: "Bridge authentication token is required." };
  }

  if (!constantTimeTokenEqual(token, expectedToken)) {
    return { ok: false, code: "auth.invalid-token", message: "Bridge authentication token is invalid." };
  }

  const plugin: AuthenticatedPlugin = {};
  if (typeof message.params?.pluginId === "string") plugin.pluginId = message.params.pluginId;
  if (typeof message.params?.pluginVersion === "string") plugin.pluginVersion = message.params.pluginVersion;
  return { ok: true, plugin };
}

export function authResponse(id: string, result: AuthResult): BridgeResponse {
  if (result.ok) {
    const plugin: JsonObject = {};
    if (result.plugin.pluginId !== undefined) plugin.pluginId = result.plugin.pluginId;
    if (result.plugin.pluginVersion !== undefined) plugin.pluginVersion = result.plugin.pluginVersion;
    return success(id, { authenticated: true, plugin });
  }
  return failure(id, result.code, result.message);
}
