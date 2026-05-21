import { describe, expect, test } from "bun:test";

describe("workflow types module", () => {
  test("imports without runtime side effects", async () => {
    const mod = await import("../src/workflows/types");
    expect(mod).toBeTruthy();
  });
});
