import { createLogseqBridgeClient } from "./bridgeClient.ts";

declare const logseq: import("./bridgeClient.ts").LogseqApi & {
  ready(callback: () => void | Promise<void>): Promise<void>;
  App: import("./bridgeClient.ts").LogseqApi["App"] & {
    showMsg?(message: string, status?: string): Promise<unknown> | unknown;
  };
};

const DEFAULT_BRIDGE_URL = "ws://127.0.0.1:52317/v1/bridge";
const URL_STORAGE_KEY = "pi.logseqBridge.url";
const TOKEN_STORAGE_KEY = "pi.logseqBridge.token";

function readConfig() {
  const url = globalThis.localStorage?.getItem(URL_STORAGE_KEY) || DEFAULT_BRIDGE_URL;
  const token = globalThis.localStorage?.getItem(TOKEN_STORAGE_KEY) || "";
  return { url, token };
}

void logseq.ready(() => {
  const { url, token } = readConfig();
  const client = createLogseqBridgeClient({
    url,
    token,
    logseq,
    reconnect: true,
    onStatus(status) {
      if (status === "missing-token") {
        void logseq.App.showMsg?.(
          `Pi Bridge is not paired. Set localStorage key ${TOKEN_STORAGE_KEY} to the Pi pairing token.`,
          "warning",
        );
      }
      console.info(`[pi-bridge] ${status}`);
    },
  });

  client.start();
});
