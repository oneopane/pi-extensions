import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ensureWorkflowDashboardServer } from "../src/dashboard-server.js";
import { createWorkflowTool, WORKFLOW_EXECUTION_PROFILES } from "../src/index.js";

export default function extension(pi: ExtensionAPI) {
  const workflowTool = createWorkflowTool({
    executionProfiles: WORKFLOW_EXECUTION_PROFILES,
    getParentThinkingLevel: () => pi.getThinkingLevel(),
  });
  pi.registerTool(workflowTool);

  pi.registerCommand("workflows:dashboard", {
    description: "Open the read-only workflow dashboard in a browser",
    handler: async (_args, ctx) => {
      const server = await ensureWorkflowDashboardServer();
      server.open();
      if (ctx.hasUI) ctx.ui.notify(`Workflow dashboard: ${server.url}`, "info");
    },
  });

  pi.registerCommand("workflows", {
    description: "Open the read-only workflow dashboard in a browser",
    handler: async (_args, ctx) => {
      const server = await ensureWorkflowDashboardServer();
      server.open();
      if (ctx.hasUI) ctx.ui.notify(`Workflow dashboard: ${server.url}`, "info");
    },
  });

  pi.on("session_start", () => {
    const active = pi.getActiveTools();
    if (!active.includes(workflowTool.name)) {
      pi.setActiveTools([...active, workflowTool.name]);
    }
  });
}
