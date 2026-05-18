import { describe, expect, test } from "bun:test";
import {
  getPromptPrimitive,
  hasPromptPrimitive,
  listPromptPrimitives,
  mergePrimitiveParams,
  validatePrimitiveApplication,
  validatePromptPrimitiveRegistry,
} from "../src/prompt";

describe("shared prompt primitive registry", () => {
  test("lists a non-empty unique generic primitive catalog", () => {
    const primitives = listPromptPrimitives();
    const ids = primitives.map(primitive => primitive.id);

    expect(primitives.length).toBeGreaterThan(20);
    expect(new Set(ids).size).toBe(ids.length);
    expect(validatePromptPrimitiveRegistry()).toEqual([]);
  });

  test("looks up known and unknown primitives", () => {
    expect(hasPromptPrimitive("capture.clean")).toBe(true);
    expect(getPromptPrimitive("capture.clean")?.category).toBe("capture");
    expect(hasPromptPrimitive("product.frame-requirements")).toBe(false);
    expect(getPromptPrimitive("missing.primitive")).toBeUndefined();
  });

  test("validates known primitive applications", () => {
    const result = validatePrimitiveApplication({ id: "capture.clean", params: { removeFiller: false } });

    expect(result.ok).toBe(true);
    expect(result.application?.id).toBe("capture.clean");
    expect(result.issues).toEqual([]);
  });

  test("reports unknown primitive applications", () => {
    const result = validatePrimitiveApplication({ id: "unknown.primitive" });

    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe("unknown-primitive");
  });

  test("validates primitive params shape and type", () => {
    const result = validatePrimitiveApplication({ id: "capture.clean", params: "not-object" });

    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe("invalid-params");

    const typeResult = validatePrimitiveApplication({ id: "capture.clean", params: { removeFiller: "yes" } });
    expect(typeResult.ok).toBe(false);
    expect(typeResult.issues[0]?.code).toBe("invalid-params");
  });

  test("warns about unknown params when primitive schema is closed", () => {
    const result = validatePrimitiveApplication({ id: "capture.clean", params: { extra: true } });

    expect(result.ok).toBe(true);
    expect(result.issues[0]?.severity).toBe("warning");
    expect(result.issues[0]?.code).toBe("unknown-param");
  });

  test("merges primitive params in default, recipe, user order", () => {
    const primitive = getPromptPrimitive("capture.clean");
    expect(primitive).toBeDefined();

    const merged = mergePrimitiveParams(primitive!, {
      params: { removeFiller: false },
      userParams: { preserveMeaning: false },
    });

    expect(merged).toEqual({ removeFiller: false, preserveMeaning: false });
  });
});
