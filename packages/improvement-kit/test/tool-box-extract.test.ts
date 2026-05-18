import { describe, expect, test } from "bun:test";
import { asRecord, collectFields, findArray, findObject, findScalar, firstContentText } from "../src/ui/toolBox/extract";

describe("toolBox extract", () => {
  test("asRecord and firstContentText handle common result shapes", () => {
    expect(asRecord(null)).toEqual({});
    expect(asRecord([1, 2])).toEqual({});
    expect(asRecord({ ok: true })).toEqual({ ok: true });
    expect(firstContentText({ content: [{ type: "image" }, { type: "text", text: "hello" }] })).toBe("hello");
  });

  test("findScalar returns first bounded nested match", () => {
    const value = { a: [{ ignored: true }, { nested: { target: 42 } }] };
    expect(findScalar(value, ["target"])).toBe("42");
    expect(findScalar({ a: { b: { target: "too deep" } } }, ["target"], 0, 1)).toBeUndefined();
  });

  test("findObject and findArray traverse nested values", () => {
    const value = { outer: { meta: { id: "m1" }, rows: [{ id: 1 }] } };
    expect(findObject(value, ["meta"])).toEqual({ id: "m1" });
    expect(findArray(value, ["rows"])).toEqual([{ id: 1 }]);
  });

  test("collectFields is configurable and has no hardcoded keys", () => {
    const value = { runId: "run-1", nested: { customId: "custom-1", ignored: "no" }, items: [{ customId: "custom-2" }] };
    expect(collectFields(value, ["customId"])).toEqual({ customId: "custom-1" });
    expect(collectFields(value, ["runId", "customId"])).toEqual({ runId: "run-1", customId: "custom-1" });
  });

  test("traversal tolerates cycles", () => {
    const value: Record<string, unknown> = { child: { target: "ok" } };
    value.self = value;
    expect(findScalar(value, ["target"])).toBe("ok");
    expect(collectFields(value, ["target"])).toEqual({ target: "ok" });
  });
});
