import { describe, expect, test } from "bun:test";
import { buildHandoffGenerationPrompt, buildHandoffSystemPrompt, makeSessionName } from "../prompt";
import { getRequiredHandoffVariant } from "../variants";

describe("handoff prompt builder", () => {
  test("system prompt forbids invented context", () => {
    const prompt = buildHandoffSystemPrompt();
    expect(prompt).toContain("Do not invent");
    expect(prompt).toContain("self-contained Markdown prompt");
  });

  test("generation prompt includes variant contract, goal, metadata, and conversation", () => {
    const variant = getRequiredHandoffVariant("rfc");
    const prompt = buildHandoffGenerationPrompt({
      variant,
      goal: "design handoff extension",
      conversationText: "User decided to keep draft mode as default.",
      cwd: "/repo",
      currentSessionFile: "/sessions/session.jsonl",
    });

    expect(prompt).toContain("id: rfc");
    expect(prompt).toContain("design handoff extension");
    expect(prompt).toContain("/repo");
    expect(prompt).toContain("/sessions/session.jsonl");
    expect(prompt).toContain("Proposed Documentation Slug And Output Directory");
    expect(prompt).toContain("User decided to keep draft mode as default.");
  });

  test("generation prompt handles empty conversation", () => {
    const variant = getRequiredHandoffVariant("implementation");
    const prompt = buildHandoffGenerationPrompt({
      variant,
      goal: "implement the feature",
      conversationText: "",
      cwd: "/repo",
    });

    expect(prompt).toContain("No prior conversation messages were available");
    expect(prompt).toContain("implementation");
  });

  test("session names are compact", () => {
    const name = makeSessionName(getRequiredHandoffVariant("debug"), "x".repeat(100));
    expect(name.startsWith("Handoff debug: ")).toBe(true);
    expect(name.length).toBeLessThanOrEqual(70);
  });
});
