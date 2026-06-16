import { describe, expect, test } from "bun:test";
import {
  authResponse,
  authenticateBridgeRequest,
  buildAuthRequest,
  constantTimeTokenEqual,
  generatePairingToken,
  isPlausiblePairingToken,
  redactToken,
} from "../src/bridge/auth";
import { request } from "../src/bridge/protocol";

describe("Logseq bridge auth", () => {
  test("generates URL-safe high-entropy pairing tokens", () => {
    const token = generatePairingToken();
    expect(isPlausiblePairingToken(token)).toBe(true);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token.length).toBeGreaterThanOrEqual(32);
  });

  test("rejects low-entropy token requests", () => {
    expect(() => generatePairingToken(8)).toThrow("at least 16 random bytes");
  });

  test("compares only plausible tokens and fails closed", () => {
    const token = "a".repeat(32);
    expect(constantTimeTokenEqual(token, token)).toBe(true);
    expect(constantTimeTokenEqual(token, "b".repeat(32))).toBe(false);
    expect(constantTimeTokenEqual("short", "short")).toBe(false);
    expect(constantTimeTokenEqual(undefined, token)).toBe(false);
  });

  test("authenticates the first bridge request with token and plugin metadata", () => {
    const expectedToken = "T".repeat(32);
    const authRequest = buildAuthRequest("auth-1", expectedToken, { pluginId: "pi-bridge", pluginVersion: "0.1.0" });

    expect(authenticateBridgeRequest(authRequest, expectedToken)).toEqual({
      ok: true,
      plugin: { pluginId: "pi-bridge", pluginVersion: "0.1.0" },
    });
  });

  test("fails closed before capability advertisement on missing, wrong, or non-auth requests", () => {
    const expectedToken = "T".repeat(32);

    expect(authenticateBridgeRequest(request("auth-1", "bridge.authenticate", {}), expectedToken)).toEqual({
      ok: false,
      code: "auth.missing-token",
      message: "Bridge authentication token is required.",
    });

    expect(authenticateBridgeRequest(buildAuthRequest("auth-2", "X".repeat(32)), expectedToken)).toEqual({
      ok: false,
      code: "auth.invalid-token",
      message: "Bridge authentication token is invalid.",
    });

    expect(authenticateBridgeRequest(request("req-1", "context.current", {}), expectedToken)).toEqual({
      ok: false,
      code: "auth.malformed",
      message: "First bridge request must be bridge.authenticate.",
    });
  });

  test("returns protocol responses for auth success and failure", () => {
    const token = "T".repeat(32);
    const ok = authenticateBridgeRequest(buildAuthRequest("auth-1", token), token);
    expect(authResponse("auth-1", ok)).toEqual({ version: 1, id: "auth-1", result: { authenticated: true, plugin: {} } });

    const bad = authenticateBridgeRequest(buildAuthRequest("auth-2", "X".repeat(32)), token);
    expect(authResponse("auth-2", bad)).toEqual({
      version: 1,
      id: "auth-2",
      error: { code: "auth.invalid-token", message: "Bridge authentication token is invalid." },
    });
  });

  test("redacts token previews", () => {
    expect(redactToken("1234567890abcdef")).toBe("1234…cdef");
    expect(redactToken("short")).toBe("[redacted]");
  });
});
