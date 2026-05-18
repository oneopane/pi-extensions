import { describe, expect, test } from "bun:test";
import { createModeStore } from "../src/ui/toolBox/modes";
import { createRenderers } from "../src/ui/toolBox/renderer";

const theme = { fg: (_name: string, text: string) => text, bold: (text: string) => text };

describe("toolBox renderer", () => {
  test("renders collapsed and expanded calls with bounded arguments", () => {
    const modeStore = createModeStore({ modes: ["normal", "compact"] as const, defaultMode: "normal" });
    const renderers = createRenderers({
      modeStore,
      profile: { label: "Example Tool", family: "data", argPriority: ["important"] }
    });

    const collapsed = renderers.renderCall({ z: "last", important: "first" }, theme).render(200).join("\n");
    expect(collapsed).toContain("[data] Example Tool");
    expect(collapsed.indexOf("important=first")).toBeLessThan(collapsed.indexOf("z=last"));

    const expanded = renderers.renderCall({ important: "x".repeat(2000) }, theme, { expanded: true, toolCallId: "call-1", executionStarted: true, argsComplete: true }).render(240).join("\n");
    expect(expanded).toContain("Status: completed · args complete");
    expect(expanded).toContain("Arguments:");
    expect(expanded.length).toBeLessThan(1400);

    modeStore.set("compact");
    expect(renderers.renderCall({ important: "x" }, theme, { expanded: true }).render(200).join("\n")).not.toContain("Arguments:");
  });

  test("renders compact and expanded results through section providers", () => {
    const modeStore = createModeStore({ modes: ["normal", "expanded"] as const, defaultMode: "normal" });
    const renderers = createRenderers({
      modeStore,
      profile: {
        label: "Example Tool",
        family: "data",
        summarize: ctx => `id=${ctx.details.id}`,
        sections: [ctx => [{ title: "Result:", lines: [`status: ${ctx.status}`, `id: ${ctx.details.id}`] }]]
      }
    });

    const compact = renderers.renderResult({ details: { status: "succeeded", id: "one" } }, { expanded: false }, theme).render(200).join("\n");
    expect(compact).toContain("✓ [data] completed · id=one");
    expect(compact).not.toContain("Result:");

    modeStore.set("expanded");
    const expanded = renderers.renderResult({ details: { status: "succeeded", id: "one" } }, { expanded: false }, theme).render(200).join("\n");
    expect(expanded).toContain("Result:");
    expect(expanded).toContain("  status: completed");
  });

  test("debug mode adds generic diagnostics and caller-supplied activity counts", () => {
    const modeStore = createModeStore({ modes: ["normal", "debug"] as const, defaultMode: "debug" });
    const renderers = createRenderers({
      modeStore,
      profile: { label: "Debug Tool", family: "ops" },
      activityItems: details => details.activities as unknown[] | undefined,
      activityType: item => String((item as any).type ?? "event")
    });

    const debug = renderers.renderResult({ details: { status: "running", activities: [{ type: "a" }, { type: "a" }, { type: "b" }] } }, { expanded: false }, theme, { toolCallId: "call-1", argsComplete: true, executionStarted: true }).render(200).join("\n");
    expect(debug).toContain("Debug:");
    expect(debug).toContain("toolCallId: call-1");
    expect(debug).toContain("argsComplete: true");
    expect(debug).toContain("activity type a: 2");
  });

  test("audit, answer-only, and copy-friendly modes use extension hooks", () => {
    const modeStore = createModeStore({ modes: ["normal", "audit", "answer-only", "copy-friendly"] as const, defaultMode: "normal" });
    const renderers = createRenderers({
      modeStore,
      getText: result => (result as any).answer,
      profile: {
        label: "Answer Tool",
        family: "agent",
        answerOnly: true,
        auditSections: [ctx => [{ title: "Audit:", lines: [`status: ${ctx.status}`] }]],
        copyLines: ctx => ["Copy", `status=${ctx.status}`]
      }
    });

    modeStore.set("audit");
    expect(renderers.renderResult({ answer: "final", details: { status: "succeeded" } }, {}, theme).render(200).join("\n")).toContain("Audit:");

    modeStore.set("answer-only");
    const answer = renderers.renderResult({ answer: "final answer", details: { status: "succeeded", id: "secret" } }, {}, theme).render(200).join("\n");
    expect(answer).toContain("final answer");
    expect(answer).not.toContain("secret");

    modeStore.set("copy-friendly");
    expect(renderers.renderResult({ answer: "final", details: { status: "succeeded" } }, {}, theme).render(200).join("\n")).toBe("Copy\nstatus=completed");
  });
});
