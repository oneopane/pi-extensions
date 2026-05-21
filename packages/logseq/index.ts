import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerReadTools } from "./src/tools/readTools";
import { registerWriteTools } from "./src/tools/writeTools";

export default function registerLogseqExtension(pi: ExtensionAPI) {
  registerReadTools(pi);
  registerWriteTools(pi);
  pi.registerCommand("logseq", {
    description: "Show Logseq extension status",
    handler: async (_args, ctx) => {
      ctx.ui.notify("Logseq extension loaded. Use logseq_* tools for filesystem-backed graph operations.", "info");
    },
  });
}
