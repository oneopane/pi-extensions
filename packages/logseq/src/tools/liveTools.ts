import { Type } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getDefaultLogseqBridgeClient, type LogseqBridgeClient, type LogseqBridgeStatus } from "../bridge/client";
import { stringifyBounded, textContent } from "./format";

const strict = { additionalProperties: false } as const;
const EmptySchema = Type.Object({}, strict);
const CurrentContextSchema = Type.Object(
  {
    includePageBlocks: Type.Optional(Type.Boolean({ description: "Include the current page block tree when the bridge supports it. Results remain bounded." })),
    maxChars: Type.Optional(Type.Integer({ minimum: 1000, maximum: 100000, description: "Maximum serialized characters to return." })),
  },
  strict,
);
const DatascriptQuerySchema = Type.Object(
  {
    query: Type.String({ minLength: 1, description: "DataScript query string passed to the Logseq plugin bridge." }),
    inputs: Type.Optional(Type.Array(Type.Any(), { description: "Optional DataScript query inputs." })),
    maxChars: Type.Optional(Type.Integer({ minimum: 1000, maximum: 100000, description: "Maximum serialized result characters to return." })),
  },
  strict,
);
const LiveInsertBlockSchema = Type.Object(
  {
    content: Type.String({ minLength: 1, description: "Block content to insert through Logseq.Editor." }),
    parentBlockUuid: Type.Optional(Type.String({ description: "Parent block UUID for Logseq.Editor.insertBlock." })),
    page: Type.Optional(Type.String({ description: "Page title for Logseq.Editor.appendBlockInPage when no parent block UUID is provided." })),
    before: Type.Optional(Type.Boolean({ description: "Insert before the target when supported by the plugin bridge." })),
    sibling: Type.Optional(Type.Boolean({ description: "Insert as sibling when supported by the plugin bridge." })),
  },
  strict,
);
const LiveUpdateBlockSchema = Type.Object(
  {
    blockUuid: Type.String({ minLength: 1, description: "Existing Logseq block UUID to update." }),
    content: Type.String({ description: "Replacement block content." }),
  },
  strict,
);

type RegisterLiveToolsOptions = { bridge?: LogseqBridgeClient };
type CurrentContextInput = { includePageBlocks?: boolean; maxChars?: number };
type DatascriptQueryInput = { query: string; inputs?: unknown[]; maxChars?: number };
type LiveInsertBlockInput = { content: string; parentBlockUuid?: string; page?: string; before?: boolean; sibling?: boolean };
type LiveUpdateBlockInput = { blockUuid: string; content: string };

export function registerLiveTools(pi: ExtensionAPI, options: RegisterLiveToolsOptions = {}) {
  const bridge = options.bridge ?? getDefaultLogseqBridgeClient();

  pi.registerTool({
    name: "logseq_bridge_status",
    label: "Logseq Bridge Status",
    description: "Inspect the optional live Logseq plugin bridge connection.",
    promptSnippet: "Check whether the optional live Logseq plugin bridge is connected and which capabilities are available.",
    promptGuidelines: ["Use logseq_bridge_status before live Logseq tools when connection state is unknown."],
    parameters: EmptySchema,
    async execute() {
      const status = await bridge.status();
      const state = status.connected ? "connected" : "disconnected";
      const caps = status.capabilities?.length ? `\nCapabilities: ${status.capabilities.join(", ")}` : "";
      const reason = status.reason ? `\nReason: ${status.reason}` : "";
      return { content: textContent(`Logseq live bridge ${state}.${caps}${reason}`), details: { source: "live-bridge", bridgeConnected: status.connected, status } };
    },
  });

  pi.registerTool({
    name: "logseq_current_context",
    label: "Logseq Current Context",
    description: "Read current page, block, selection, and editing state from the live Logseq bridge.",
    promptSnippet: "Read current page, block, selection, and editing state from a connected Logseq plugin bridge.",
    promptGuidelines: ["Use this for live editor context; use filesystem tools when Logseq is not connected."],
    parameters: CurrentContextSchema,
    async execute(_id, params) {
      const input = params as CurrentContextInput;
      await requireCapability(bridge, "current-context");
      const result = await bridge.request("context.current", { includePageBlocks: Boolean(input.includePageBlocks) });
      const bounded = stringifyBounded(result, input.maxChars);
      return liveResult("Current Logseq context", result, bounded);
    },
  });

  pi.registerTool({
    name: "logseq_datascript_query",
    label: "Logseq DataScript Query",
    description: "Run a bounded DataScript query through the connected Logseq plugin bridge.",
    promptSnippet: "Run a bounded DataScript query through the connected Logseq plugin bridge.",
    promptGuidelines: ["Prefer narrow queries and set maxChars for large results. This tool requires a live bridge."],
    parameters: DatascriptQuerySchema,
    async execute(_id, params) {
      const input = params as DatascriptQueryInput;
      await requireCapability(bridge, "datascript-query");
      const result = await bridge.request("datascript.query", { query: input.query, inputs: input.inputs ?? [] });
      const bounded = stringifyBounded(result, input.maxChars);
      return liveResult("Logseq DataScript result", result, bounded);
    },
  });

  pi.registerTool({
    name: "logseq_live_insert_block",
    label: "Logseq Live Insert Block",
    description: "Insert a block through official live Logseq editor APIs via the bridge.",
    promptSnippet: "Insert a block through official live Logseq editor APIs via the bridge.",
    promptGuidelines: ["Requires a connected live bridge with editor-write capability; it does not fall back to filesystem mutation."],
    parameters: LiveInsertBlockSchema,
    async execute(_id, params) {
      const input = params as LiveInsertBlockInput;
      if (!input.parentBlockUuid && !input.page) throw new Error("logseq_live_insert_block requires either parentBlockUuid or page.");
      await requireCapability(bridge, "editor-write");
      const method = input.parentBlockUuid ? "editor.insertBlock" : "editor.appendBlockInPage";
      const result = await bridge.request(method, input);
      return { content: textContent("Inserted Logseq block through live bridge."), details: { source: "live-bridge", bridgeConnected: true, result } };
    },
  });

  pi.registerTool({
    name: "logseq_live_update_block",
    label: "Logseq Live Update Block",
    description: "Update an existing block through official live Logseq editor APIs via the bridge.",
    promptSnippet: "Update an existing block through official live Logseq editor APIs via the bridge.",
    promptGuidelines: ["Requires a connected live bridge with editor-write capability; it does not fall back to filesystem mutation."],
    parameters: LiveUpdateBlockSchema,
    async execute(_id, params) {
      const input = params as LiveUpdateBlockInput;
      await requireCapability(bridge, "editor-write");
      const result = await bridge.request("editor.updateBlock", input);
      return { content: textContent("Updated Logseq block through live bridge."), details: { source: "live-bridge", bridgeConnected: true, result } };
    },
  });
}

async function requireCapability(bridge: LogseqBridgeClient, capability: string): Promise<LogseqBridgeStatus> {
  const status = await bridge.status();
  if (!status.connected) throw new Error(`Logseq live bridge is disconnected${status.reason ? `: ${status.reason}` : "."}`);
  if (status.authenticated === false) throw new Error("Logseq live bridge is connected but not authenticated.");
  if (!status.capabilities?.includes(capability)) throw new Error(`Logseq live bridge is missing required capability: ${capability}`);
  return status;
}

function liveResult(label: string, result: unknown, bounded: { text: string; truncated: boolean; omittedChars: number }) {
  return {
    content: textContent(`${label}:\n${bounded.text}`),
    details: { source: "live-bridge", bridgeConnected: true, result, truncated: bounded.truncated, omittedChars: bounded.omittedChars },
  };
}
