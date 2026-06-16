import type { LogseqBridgeClient, LogseqBridgeStatus, LogseqBridgeRequestOptions } from "./client";
import { LOGSEQ_BRIDGE_PROTOCOL_VERSION, type JsonObject } from "./protocol";
import { startLogseqBridgeServer, type LogseqBridgeServerHandle, type StartLogseqBridgeServerOptions } from "./server";

export interface LogseqBridgeServiceStartOptions extends StartLogseqBridgeServerOptions {}

export type LogseqBridgeServiceStatus = LogseqBridgeStatus & {
  running: boolean;
  protocolVersion: typeof LOGSEQ_BRIDGE_PROTOCOL_VERSION;
  startedAt?: string;
  requestsHandled: number;
};

export class LogseqBridgeService implements LogseqBridgeClient {
  private handle: LogseqBridgeServerHandle | undefined;

  async start(options: LogseqBridgeServiceStartOptions = {}): Promise<{ endpoint: string; token: string; status: LogseqBridgeServiceStatus }> {
    if (this.handle) return { endpoint: this.handle.endpoint, token: this.handle.token, status: this.handle.status() };
    this.handle = await startLogseqBridgeServer(options);
    return { endpoint: this.handle.endpoint, token: this.handle.token, status: this.handle.status() };
  }

  async stop(): Promise<LogseqBridgeServiceStatus> {
    if (!this.handle) return this.status();
    const previous = this.handle.status();
    await this.handle.close();
    this.handle = undefined;
    return { ...previous, running: false, connected: false, authenticated: false, reason: "stopped" };
  }

  status(): LogseqBridgeServiceStatus {
    if (!this.handle) return { running: false, connected: false, authenticated: false, protocolVersion: LOGSEQ_BRIDGE_PROTOCOL_VERSION, capabilities: [], requestsHandled: 0, reason: "stopped" };
    return this.handle.status();
  }

  async request<T = unknown>(method: string, params: JsonObject = {}, options: LogseqBridgeRequestOptions = {}): Promise<T> {
    if (!this.handle) throw new Error("Logseq bridge is not running");
    return this.handle.request<T>(method, params, options.timeoutMs);
  }
}

export const logseqBridgeService = new LogseqBridgeService();
