import { describe, expect, test } from "bun:test";
import { toolBox as rootToolBox } from "../index";
import { toolBox as sdkToolBox } from "../src/sdk";

describe("toolBox exports", () => {
  test("root namespace exposes renderer primitives", () => {
    expect(typeof rootToolBox.createRenderers).toBe("function");
    expect(typeof rootToolBox.createModeStore).toBe("function");
    expect(typeof rootToolBox.createLineBlock).toBe("function");
    const action: rootToolBox.ToolBoxAction = { id: "copy", label: "Copy" };
    expect(action.id).toBe("copy");
  });

  test("SDK namespace exposes renderer primitives", () => {
    expect(typeof sdkToolBox.createRenderers).toBe("function");
    expect(typeof sdkToolBox.createModeStore).toBe("function");
    expect(typeof sdkToolBox.createLineBlock).toBe("function");
  });
});
