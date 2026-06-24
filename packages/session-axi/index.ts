import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { okText } from "@oneopane/shared/axi";
import {
  classifySessionShellCommand,
  formatSessionQueryResult,
  formatSessionReadResult,
  formatSessionReportResult,
  runSessionQuery,
  runSessionRead,
  runSessionReport,
  type SessionQueryMode,
  type SessionReadMode,
  type SessionReportKind,
  type SessionScope,
} from "@oneopane/shared/session-axi";
import { Type } from "typebox";

type ToolCtx = { cwd?: string; sessionManager?: { getSessionFile?: () => string | undefined } } | undefined;

type SessionQueryParams = {
  mode?: SessionQueryMode;
  query?: string;
  ref?: string;
  scope?: SessionScope;
  cwd?: string;
  toolName?: string;
  limit?: number;
  maxFiles?: number;
  maxBytesPerFile?: number;
  maxChars?: number;
  full?: boolean;
};

type SessionReadParams = {
  ref?: string;
  mode?: SessionReadMode;
  scope?: SessionScope;
  toolName?: string;
  line?: number;
  contextLines?: number;
  includeToolArgs?: boolean;
  includeToolResults?: boolean;
  limit?: number;
  maxBytes?: number;
  maxLines?: number;
  maxChars?: number;
  full?: boolean;
};

type SessionReportParams = {
  kind?: SessionReportKind;
  query?: string;
  scope?: SessionScope;
  cwd?: string;
  toolName?: string;
  limit?: number;
  maxFiles?: number;
  maxBytesPerFile?: number;
  maxChars?: number;
  full?: boolean;
};

const Scope = Type.Optional(Type.Union([Type.Literal("project"), Type.Literal("global"), Type.Literal("current")]));
const Limit = Type.Optional(Type.Number());
const Full = Type.Optional(Type.Boolean());
const MaxChars = Type.Optional(Type.Number());

function rootFrom(ctx: ToolCtx): string {
  return ctx?.cwd ?? process.cwd();
}

function currentSessionFile(ctx: ToolCtx): string | undefined {
  return ctx?.sessionManager?.getSessionFile?.();
}

export default function registerSessionAxi(pi: ExtensionAPI) {
  pi.on("tool_call", (event) => {
    if (event.toolName !== "bash") return undefined;
    const command = typeof event.input?.command === "string" ? event.input.command : "";
    const classified = classifySessionShellCommand(command);
    if (!classified) return undefined;
    return { block: true, reason: `${classified.reason} Use ${classified.tool} instead.` };
  });

  pi.registerTool({
    name: "session_query",
    label: "Session AXI: Query",
    description: "Read-only Pi session discovery and schema-aware search across prior JSONL sessions.",
    promptSnippet: "Use session_query instead of raw rg/find/jq/python over ~/.pi/agent/sessions.",
    promptGuidelines: [
      "Read-only Pi session discovery/search tool.",
      "Defaults to project scope; use scope=global explicitly for all Pi sessions.",
      "Outputs are redacted and bounded; use session_read for one selected session.",
    ],
    parameters: Type.Object({
      mode: Type.Optional(Type.Union([Type.Literal("recent"), Type.Literal("search"), Type.Literal("resolve")])),
      query: Type.Optional(Type.String()),
      ref: Type.Optional(Type.String()),
      scope: Scope,
      cwd: Type.Optional(Type.String()),
      toolName: Type.Optional(Type.String()),
      limit: Limit,
      maxFiles: Type.Optional(Type.Number()),
      maxBytesPerFile: Type.Optional(Type.Number()),
      maxChars: MaxChars,
      full: Full,
    }),
    execute: async (_id: string, p: SessionQueryParams, _signal, _onUpdate, ctx) => {
      const result = await runSessionQuery({ root: rootFrom(ctx), currentSessionFile: currentSessionFile(ctx), ...p });
      return okText(formatSessionQueryResult(result, p.maxChars, p.full), { ...result });
    },
  });

  pi.registerTool({
    name: "session_read",
    label: "Session AXI: Read",
    description: "Read one Pi JSONL session as a bounded summary, transcript, tool-call table, or excerpt.",
    promptSnippet: "Use session_read for bounded, redacted inspection of a prior Pi session.",
    promptGuidelines: [
      "Read-only Pi session reader.",
      "Use ref=current for the active session when available, or a session id/file returned by session_query.",
      "Thinking/media payloads are not emitted; tool args/results are summarized unless explicitly requested.",
    ],
    parameters: Type.Object({
      ref: Type.Optional(Type.String()),
      mode: Type.Optional(Type.Union([Type.Literal("summary"), Type.Literal("transcript"), Type.Literal("tools"), Type.Literal("excerpt")])),
      scope: Scope,
      toolName: Type.Optional(Type.String()),
      line: Type.Optional(Type.Number()),
      contextLines: Type.Optional(Type.Number()),
      includeToolArgs: Type.Optional(Type.Boolean()),
      includeToolResults: Type.Optional(Type.Boolean()),
      limit: Limit,
      maxBytes: Type.Optional(Type.Number()),
      maxLines: Type.Optional(Type.Number()),
      maxChars: MaxChars,
      full: Full,
    }),
    execute: async (_id: string, p: SessionReadParams, _signal, _onUpdate, ctx) => {
      const result = await runSessionRead({ root: rootFrom(ctx), currentSessionFile: currentSessionFile(ctx), ...p });
      return okText(formatSessionReadResult(result, { maxChars: p.maxChars, full: p.full, includeToolArgs: p.includeToolArgs, includeToolResults: p.includeToolResults }), { ...result });
    },
  });

  pi.registerTool({
    name: "session_report",
    label: "Session AXI: Report",
    description: "Compute compact reports over Pi sessions: overview, usage stats, error stats, or extractive handoff context.",
    promptSnippet: "Use session_report for tool usage/error summaries or extractive handoff context from prior Pi sessions.",
    promptGuidelines: [
      "Read-only report tool over Pi sessions.",
      "Defaults to project scope and redacted summaries.",
      "Use kind=handoff_context for extractive evidence that packages/handoff can later consume.",
    ],
    parameters: Type.Object({
      kind: Type.Optional(Type.Union([Type.Literal("overview"), Type.Literal("usage_stats"), Type.Literal("error_stats"), Type.Literal("handoff_context")])),
      query: Type.Optional(Type.String()),
      scope: Scope,
      cwd: Type.Optional(Type.String()),
      toolName: Type.Optional(Type.String()),
      limit: Limit,
      maxFiles: Type.Optional(Type.Number()),
      maxBytesPerFile: Type.Optional(Type.Number()),
      maxChars: MaxChars,
      full: Full,
    }),
    execute: async (_id: string, p: SessionReportParams, _signal, _onUpdate, ctx) => {
      const result = await runSessionReport({ root: rootFrom(ctx), currentSessionFile: currentSessionFile(ctx), ...p });
      return okText(formatSessionReportResult(result, p.maxChars, p.full), { ...result });
    },
  });
}

export const __testing = { classifySessionShellCommand };
