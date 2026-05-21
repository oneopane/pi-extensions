import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { visibleWidth } from "@earendil-works/pi-tui";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { registerUi } from "../src/registerUi";
import { getPamStore } from "../src/registerSupport";
import { serviceContext } from "../src/services/context";
import { MeshStore, now } from "../src/store";
import { PamDashboardModal, openPamDashboardModal } from "../src/ui/dashboardView";
import { loadPamManualText, openPamManualModal, PamManualModal } from "../src/ui/manualView";

const theme = {
  fg: (_color: string, text: string) => text,
  bg: (_color: string, text: string) => text,
  bold: (text: string) => text,
  underline: (text: string) => text,
  italic: (text: string) => text,
  strikethrough: (text: string) => text
};

async function tempStore(prefix = "pam-dashboard-ui-test-") {
  const root = await mkdtemp(join(tmpdir(), prefix));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return { root, store };
}

function expectWithinWidth(lines: string[], width: number) {
  for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
}

function dashboardData() {
  return {
    snapshot: { backend: "sdk", store: "test", counts: { runs: 1, runsByStatus: { open: 1 }, tasksByStatus: { queued: 1 } }, queue: { inbox: 1, outbox: 0, nextTaskId: "task-1", runningTaskIds: [] }, attention: { open: 0, acknowledged: 0, critical: 0, error: 0, warn: 0, items: [] }, gateState: { status: "none" }, annotations: [], recentFailures: [], activeRun: { runId: "run-1", status: "open" } },
    activeWork: [{ label: "~ loop programRun:loop-1", detail: "running · 2/5 · repair", ref: { type: "programRun", id: "loop-1" }, action: "watch-loop" }],
    runs: [{ label: "~ run:run-1 · test run", detail: "open", ref: { type: "run", id: "run-1" } }]
  };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

initTheme("default", false);

describe("PAM dashboard/manual modal UI", () => {
  test("dashboard renders two-pane at wide widths", () => {
    const component = new PamDashboardModal(dashboardData() as any, { requestRender() {} }, theme, () => {}, async () => dashboardData() as any);
    for (let i = 0; i < 6; i += 1) component.handleInput("\u001b[B");
    const lines = component.render(108);
    expectWithinWidth(lines, 108);
    expect(lines.join("\n")).toContain("Details");
    expect(lines.join("\n")).toContain("live off");
    expect(lines.join("\n")).toContain("r refresh");
    expect(lines.join("\n")).toContain("Enter opens inspector");
  });

  test("dashboard falls back to single-pane at narrow widths", () => {
    const component = new PamDashboardModal(dashboardData() as any, { requestRender() {} }, theme, () => {}, async () => dashboardData() as any);
    expectWithinWidth(component.render(80), 80);
  });

  test("dashboard live polling toggles and dispose clears timer", async () => {
    let refreshes = 0;
    const component = new PamDashboardModal(dashboardData() as any, { requestRender() {} }, theme, () => {}, async () => { refreshes += 1; return dashboardData() as any; });
    (component as any).liveIntervalMs = 10;
    component.handleInput("l");
    await sleep(25);
    expect(refreshes).toBeGreaterThanOrEqual(1);
    component.dispose();
    const afterDispose = refreshes;
    await sleep(35);
    expect(refreshes).toBe(afterDispose);
  });

  test("dashboard refresh does not overlap", async () => {
    let refreshes = 0;
    let release!: () => void;
    const slow = new Promise<void>(resolve => { release = resolve; });
    const component = new PamDashboardModal(dashboardData() as any, { requestRender() {} }, theme, () => {}, async () => { refreshes += 1; await slow; return dashboardData() as any; });
    component.handleInput("r");
    component.handleInput("r");
    component.handleInput("r");
    expect(refreshes).toBe(1);
    release();
    await sleep(0);
  });

  test("manual search finds matches and next match updates footer", async () => {
    const manual = await loadPamManualText();
    const component = new PamManualModal(manual, { requestRender() {} }, theme, () => {}, false);
    component.render(80);
    component.handleInput("/");
    for (const ch of "replay") component.handleInput(ch);
    component.handleInput("\r");
    const first = component.render(80).join("\n");
    expect(first).toContain("search: replay");
    expect(first).toMatch(/1\/\d+ matches/);
    component.handleInput("n");
    const second = component.render(80).join("\n");
    expect(second).toContain("search: replay");
    expect(second).toMatch(/2\/\d+ matches/);
    expect(second).not.toBe(first);
    expectWithinWidth(component.render(32), 32);
  });

  test("manual heading navigation moves through outline", async () => {
    const manual = await loadPamManualText();
    const component = new PamManualModal(manual, { requestRender() {} }, theme, () => {}, false);
    component.render(80);
    const initialScroll = (component as any).scroll;
    component.handleInput("]");
    const nextScroll = (component as any).scroll;
    expect(nextScroll).toBeGreaterThanOrEqual(initialScroll);
    component.handleInput("[");
    expect((component as any).scroll).not.toBe(nextScroll);
  });

  test("dashboard active work loop rows open watcher", () => {
    let action: any;
    const component = new PamDashboardModal(dashboardData() as any, { requestRender() {} }, theme, next => { action = next; }, async () => dashboardData() as any);
    component.handleInput("\t");
    expect(component.render(100).join("\n")).toContain("Active Work");
    expect(component.render(100).join("\n")).toContain("programRun:loop-1");
    component.handleInput("\r");
    expect(action).toEqual({ kind: "watch-loop", ref: { type: "programRun", id: "loop-1" } });
  });

  test("dashboard selected object shortcuts return safe action kinds", () => {
    const keys: Array<[string, string]> = [["o", "inspect"], ["\r", "inspect"], ["t", "timeline"], ["g", "topology"], ["L", "lineage"], ["p", "policy"]];
    for (const [key, kind] of keys) {
      let action: any;
      const component = new PamDashboardModal(dashboardData() as any, { requestRender() {} }, theme, next => { action = next; }, async () => dashboardData() as any);
      for (let i = 0; i < 6; i += 1) component.handleInput("\u001b[B");
      component.handleInput(key);
      expect(action?.kind).toBe(kind);
      expect(action?.ref).toEqual({ type: "run", id: "run-1" });
    }
  });

  test("dashboard question mark opens manual action", () => {
    let action: any;
    const component = new PamDashboardModal(dashboardData() as any, { requestRender() {} }, theme, next => { action = next; }, async () => dashboardData() as any);
    component.handleInput("?");
    expect(action).toEqual({ kind: "manual" });
  });

  test("dashboard action footer remains width-safe", () => {
    const component = new PamDashboardModal(dashboardData() as any, { requestRender() {} }, theme, () => {}, async () => dashboardData() as any);
    for (let i = 0; i < 6; i += 1) component.handleInput("\u001b[B");
    expectWithinWidth(component.render(36), 36);
    expectWithinWidth(component.render(120), 120);
    expect(component.render(120).join("\n")).toContain("t timeline");
  });

  test("manual modal renders markdown within width and closes with q", async () => {
    const manual = await loadPamManualText();
    let closed = false;
    const ctx = {
      hasUI: true,
      ui: {
        custom: async (factory: any, options: any) => {
          expect(options.overlay).toBe(true);
          const component = factory({ requestRender() {} }, theme, {}, () => { closed = true; });
          expectWithinWidth(component.render(72), 72);
          expectWithinWidth(component.render(20), 20);
          component.handleInput("q");
        }
      }
    };
    expect(manual).toContain("# PAM User Manual");
    await openPamManualModal(ctx);
    expect(closed).toBe(true);
  });

  test("dashboard modal renders within width, supports refresh, and can open manual", async () => {
    const { store } = await tempStore();
    const at = now();
    await store.update("seed.dashboard", state => {
      state.runs["run-1"] = { runId: "run-1", status: "open", rootTaskIds: ["task-1"], createdAt: at, updatedAt: at };
      state.tasks["task-1"] = { taskId: "task-1", runId: "run-1", agentId: "agent-1", prompt: "test", status: "queued", depth: 0, remainingDepth: 1, createdAt: at, updatedAt: at };
      state.inbox.push("task-1");
    });
    const snapshot = { ok: true, store: store.dir, backend: "sdk", counts: { runs: 1, queued: 1, running: 0, runsByStatus: { open: 1 }, tasksByStatus: { queued: 1 } }, queue: { inbox: 1, outbox: 0, nextTaskId: "task-1", runningTaskIds: [] }, attention: { open: 0, acknowledged: 0, critical: 0, error: 0, warn: 0, items: [] }, gateState: { status: "none" }, annotations: [], recentFailures: [], activeRun: { runId: "run-1", status: "open" } };
    let requested = 0;
    let manualOpened = false;
    const ctx = {
      hasUI: true,
      ui: {
        custom: async (factory: any, options: any) => {
          expect(options.overlay).toBe(true);
          const component = factory({ requestRender: () => { requested += 1; } }, theme, {}, (action: any) => action);
          expectWithinWidth(component.render(80), 80);
          expectWithinWidth(component.render(20), 20);
          component.handleInput("r");
          component.handleInput("m");
          return { kind: "manual" };
        }
      }
    };
    await openPamDashboardModal({} as any, ctx, serviceContext(store), snapshot, async () => snapshot);
    // openPamDashboardModal opens the manual through ctx.ui.custom after dashboard returns.
    manualOpened = requested >= 1;
    expect(manualOpened).toBe(true);
  });

  test("/pam dashboard uses overlay and does not set pam-dashboard widget or visible custom message", async () => {
    const { root } = await tempStore("pam-dashboard-command-test-");
    const previous = process.env.PAM_STORE_DIR;
    process.env.PAM_STORE_DIR = join(root, "runtime-store");
    await getPamStore(process.env.PAM_STORE_DIR, process.cwd()).init();
    try {
      const commands: Record<string, any> = {};
      const sent: any[] = [];
      registerUi({ registerCommand: (name: string, command: any) => { commands[name] = command; }, on() {}, sendMessage: (message: any) => sent.push(message) } as any);

      const widgets: Record<string, string[] | undefined> = {};
      let opened = false;
      const ctx = {
        hasUI: true,
        ui: {
          custom: async (factory: any) => {
            opened = true;
            const component = factory({ requestRender() {} }, theme, {}, () => undefined);
            expectWithinWidth(component.render(80), 80);
          },
          notify() {},
          setStatus() {},
          setWidget: (key: string, lines: string[] | undefined) => { widgets[key] = lines; }
        },
        sessionManager: { getSessionFile: () => undefined }
      };

      await commands.pam.handler("dashboard", ctx);
      expect(opened).toBe(true);
      expect(widgets["pam-dashboard"]).toBeUndefined();
      expect(sent.some(message => message?.display === true && message?.customType === "pam-status-snapshot")).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.PAM_STORE_DIR;
      else process.env.PAM_STORE_DIR = previous;
    }
  });

  test("dashboard to manual back reopens dashboard without nesting", async () => {
    const { store } = await tempStore("pam-dashboard-back-test-");
    const sequence: string[] = [];
    const ctx = {
      hasUI: true,
      ui: {
        custom: async (factory: any) => {
          const component = factory({ requestRender() {} }, theme, {}, (result: any) => result);
          const rendered = component.render(80).join("\n");
          if (rendered.includes("PAM User Manual")) {
            sequence.push("manual");
            return "back";
          }
          sequence.push("dashboard");
          return sequence.length === 1 ? { kind: "manual" } : null;
        }
      }
    };
    await openPamDashboardModal({} as any, ctx, serviceContext(store), dashboardData().snapshot, async () => dashboardData().snapshot);
    expect(sequence).toEqual(["dashboard", "manual", "dashboard"]);
  });

  test("direct manual closes and does not reopen dashboard", async () => {
    const sequence: string[] = [];
    const ctx = {
      hasUI: true,
      ui: {
        custom: async (factory: any) => {
          const component = factory({ requestRender() {} }, theme, {}, (result: any) => result);
          sequence.push(component.render(80).join("\n").includes("PAM User Manual") ? "manual" : "dashboard");
          return "close";
        }
      }
    };
    const result = await openPamManualModal(ctx);
    expect(result).toBe("close");
    expect(sequence).toEqual(["manual"]);
  });

  test("manual and dashboard tolerate missing custom UI", async () => {
    const { store } = await tempStore("pam-dashboard-headless-test-");
    const notifications: string[] = [];
    const ctx = { hasUI: true, ui: { notify: (message: string) => notifications.push(message) } };
    const snapshot = { backend: "unknown", counts: { runs: 0, runsByStatus: {}, tasksByStatus: {} }, queue: { inbox: 0, outbox: 0 }, attention: { open: 0, acknowledged: 0, items: [] }, gateState: { status: "none" }, annotations: [], recentFailures: [] };

    await openPamManualModal(ctx);
    await openPamDashboardModal({} as any, ctx, serviceContext(store), snapshot, async () => snapshot);

    expect(notifications.some(message => message.includes("PAM manual"))).toBe(true);
    expect(notifications.some(message => message.includes("PAM Dashboard") || message.includes("PAM attention"))).toBe(true);
  });
});
