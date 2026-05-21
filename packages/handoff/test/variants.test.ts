import { describe, expect, test } from "bun:test";
import { HANDOFF_VARIANTS, getHandoffVariant } from "../variants";

describe("handoff variants", () => {
  test("defines unique ids and commands", () => {
    const ids = new Set(HANDOFF_VARIANTS.map((variant) => variant.id));
    const commands = new Set(HANDOFF_VARIANTS.map((variant) => variant.command));
    expect(ids.size).toBe(HANDOFF_VARIANTS.length);
    expect(commands.size).toBe(HANDOFF_VARIANTS.length);
  });

  test("each variant has enough metadata to generate a prompt", () => {
    for (const variant of HANDOFF_VARIANTS) {
      expect(variant.command).toBe(`handoff:${variant.id}`);
      expect(variant.description.length).toBeGreaterThan(20);
      expect(variant.nextAgentRole.length).toBeGreaterThan(10);
      expect(variant.requiredSections.length).toBeGreaterThan(8);
      expect(variant.behaviorInstructions.length).toBeGreaterThan(3);
      expect(variant.finalResponseInstructions.length).toBeGreaterThan(2);
    }
  });

  test("resolves ids, commands, and aliases", () => {
    expect(getHandoffVariant("rfc")?.id).toBe("rfc");
    expect(getHandoffVariant("handoff:test")?.id).toBe("test");
    expect(getHandoffVariant("impl")?.id).toBe("implementation");
    expect(getHandoffVariant("root-cause")?.id).toBe("debug");
    expect(getHandoffVariant("nope")).toBeUndefined();
  });
});
