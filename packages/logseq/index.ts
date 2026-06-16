import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { logseqBridgeService } from "./src/bridge/service";
import { registerLiveTools } from "./src/tools/liveTools";
import { registerReadTools } from "./src/tools/readTools";
import { registerWriteTools } from "./src/tools/writeTools";

export default function registerLogseqExtension(pi: ExtensionAPI) {
  registerReadTools(pi);
  registerWriteTools(pi);
  registerLiveTools(pi, { bridge: logseqBridgeService });
  pi.registerCommand("logseq", {
    description: "Show Logseq extension status",
    handler: async (_args, ctx) => {
      const bridge = logseqBridgeService.status();
      ctx.ui.notify(`Logseq extension loaded. Filesystem tools are available. Bridge service: ${bridge.running ? `running at ${bridge.endpoint}` : "stopped"}.`, "info");
    },
  });
  pi.registerCommand("logseq:bridge", {
    description: "Manage the opt-in local Logseq bridge service: status, start, stop.",
    handler: async (args, ctx) => {
      const parts = commandParts(args);
      const action = parts[0] ?? "status";
      if (action === "status") {
        const status = logseqBridgeService.status();
        ctx.ui.notify(`Logseq bridge ${status.running ? `running at ${status.endpoint} (${status.requestsHandled} request(s))` : "stopped"}.`, "info");
        return;
      }
      if (action === "start") {
        const port = valueAfter(parts, "--port");
        const token = valueAfter(parts, "--token");
        const result = await logseqBridgeService.start({ port: port ? Number(port) : undefined, token });
        ctx.ui.notify(`Logseq bridge WebSocket started at ${result.endpoint}. Configure the Logseq plugin with token: ${result.token}`, "info");
        return;
      }
      if (action === "stop") {
        const status = await logseqBridgeService.stop();
        ctx.ui.notify(`Logseq bridge stopped${status.endpoint ? ` (${status.endpoint})` : ""}.`, "info");
        return;
      }
      ctx.ui.notify("Usage: /logseq:bridge [status|start [--port n] [--token token]|stop]", "info");
    },
  });
}

function commandParts(args: unknown): string[] {
  if (Array.isArray(args)) return args.map(String);
  return String(args ?? "").trim().split(/\s+/).filter(Boolean);
}

function valueAfter(parts: string[], flag: string): string | undefined {
  const index = parts.indexOf(flag);
  return index >= 0 ? parts[index + 1] : undefined;
}
