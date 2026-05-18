import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { createLineBlock } from "../src/ui/toolBox/lineBlock";

const red = (text: string) => `\x1b[31m${text}\x1b[39m`;

describe("toolBox line block", () => {
  test("lines never exceed render width", () => {
    const component = createLineBlock(["abcdefghijklmnopqrstuvwxyz", "short"]);
    const lines = component.render(8);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(8);
  });

  test("ANSI styling remains display-width safe", () => {
    const component = createLineBlock(["alpha beta gamma delta"], { styleLine: line => red(line) });
    const lines = component.render(10);
    expect(lines.join("\n")).toContain("\x1b[31m");
    for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(10);
  });

  test("narrow lines split on middot separators before wrapping", () => {
    const component = createLineBlock("run=1 · invocation=2 · status=completed");
    const rendered = component.render(18);
    expect(rendered).toEqual(expect.arrayContaining(["run=1", "  invocation=2", "  status=completed"]));
    for (const line of rendered) expect(visibleWidth(line)).toBeLessThanOrEqual(18);
  });

  test("narrow table-like rows split cells before truncation", () => {
    const component = createLineBlock("  alpha-column     beta-column     gamma-column");
    const rendered = component.render(16);
    expect(rendered).toEqual(["  alpha-column", "    beta-column", "    gamma-column"]);
    for (const line of rendered) expect(visibleWidth(line)).toBeLessThanOrEqual(16);
  });
});
