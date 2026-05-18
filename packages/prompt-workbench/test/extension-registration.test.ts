import { describe, expect, test } from "bun:test";
import promptWorkbenchExtension from "../index";
import { PROMPT_PRESET_COMMANDS } from "../command-map";
import { fakePi } from "../../../test/helpers";

describe("prompt workbench extension registration", () => {
  test("registers prompt commands and does not expose removed clarify commands", () => {
    const { pi, commands } = fakePi();
    promptWorkbenchExtension(pi as any);

    for (const commandName of PROMPT_PRESET_COMMANDS) {
      expect(commands[commandName]).toBeDefined();
      expect(commands[commandName].description).toContain(commandName === "prompt:improve" ? "Improve rough notes" : "Improve rough notes using");
      expect(typeof commands[commandName].handler).toBe("function");
    }

    expect(commands["prompt:workbench"]?.description).toContain("Open the prompt workbench");
    expect(commands["prompt:refine"]?.description).toContain("correction note");
    expect(Object.keys(commands).filter(name => name.startsWith("clarify:"))).toEqual([]);
  });
});
