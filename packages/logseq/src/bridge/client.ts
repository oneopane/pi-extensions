export type LogseqBridgeCapability = "current-context" | "editor-read" | "editor-write" | "datascript-query" | string;

export type LogseqBridgeStatus = {
  connected: boolean;
  protocolVersion?: number;
  authenticated?: boolean;
  capabilities?: LogseqBridgeCapability[];
  graph?: string;
  plugin?: { id?: string; version?: string };
  endpoint?: string;
  reason?: string;
  requestsHandled?: number;
};

export type LogseqBridgeRequestOptions = {
  timeoutMs?: number;
};

export interface LogseqBridgeClient {
  status(): LogseqBridgeStatus | Promise<LogseqBridgeStatus>;
  request<T = unknown>(method: string, params?: Record<string, unknown>, options?: LogseqBridgeRequestOptions): Promise<T>;
}

class DisconnectedLogseqBridgeClient implements LogseqBridgeClient {
  status(): LogseqBridgeStatus {
    return { connected: false, authenticated: false, capabilities: [], reason: "Logseq live bridge is not configured or connected." };
  }

  async request(): Promise<never> {
    throw new Error("Logseq live bridge is disconnected. Start /logseq:bridge start and connect the Logseq plugin, then retry the live tool.");
  }
}

const defaultBridgeClient = new DisconnectedLogseqBridgeClient();

export function getDefaultLogseqBridgeClient(): LogseqBridgeClient {
  return defaultBridgeClient;
}
