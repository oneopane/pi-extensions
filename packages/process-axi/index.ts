import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { okText } from "@oneopane/shared/axi";
import { formatProcessCheckResult, formatProcessJobResult, formatProcessLogsResult, formatProcessQueryResult, formatProcessWaitResult, processShellBlockReason, readManagedLogTail, runProcessCheck, runProcessJob, runProcessQuery, waitForProcessTarget } from "@oneopane/shared/process-axi";
import { Type } from "typebox";

type ProcessQueryParams = { kind?: "managed" | "ports" | "health"; limit?: number; full?: boolean };
type ProcessJobParams = { action: "start" | "stop" | "restart" | "cleanup"; jobId?: string; name?: string; argv?: string[]; script?: string; packageManager?: "bun" | "npm" | "pnpm" | "yarn"; cwd?: string; port?: number; healthUrl?: string; healthMethod?: "GET" | "HEAD"; logPattern?: string; signal?: NodeJS.Signals; removeLogs?: boolean; dryRun?: boolean; confirm?: boolean };
type ProcessWaitParams = { target: "job" | "tcp" | "http" | "log"; jobId?: string; name?: string; state?: "running" | "stopped"; host?: string; port?: number; url?: string; method?: "GET" | "HEAD"; pattern?: string; regex?: boolean; timeoutMs?: number; intervalMs?: number };
type ProcessLogsParams = { jobId?: string; name?: string; lines?: number; maxChars?: number; full?: boolean };
type ProcessCheckParams = { kind: "tcp" | "http"; host?: string; port?: number; url?: string; method?: "GET" | "HEAD"; timeoutMs?: number };

const Full = Type.Optional(Type.Boolean());
const Limit = Type.Optional(Type.Number());
const HttpMethod = Type.Optional(Type.Union([Type.Literal("GET"), Type.Literal("HEAD")]));
const PackageManager = Type.Optional(Type.Union([Type.Literal("bun"), Type.Literal("npm"), Type.Literal("pnpm"), Type.Literal("yarn")]));
const Signal = Type.Optional(Type.Union([Type.Literal("SIGTERM"), Type.Literal("SIGINT"), Type.Literal("SIGKILL")]));

export default function registerProcessAxi(pi: ExtensionAPI) {
  pi.on("tool_call", (event) => {
    if (event.toolName !== "bash") return undefined;
    const command = typeof event.input?.command === "string" ? event.input.command : "";
    const reason = processShellBlockReason(command);
    return reason ? { block: true, reason } : undefined;
  });

  pi.registerTool({
    name: "process_query",
    label: "Process AXI: Query",
    description: "Compact read-only process summaries for managed jobs, local listening ports, and managed health checks.",
    promptSnippet: "Use process_query for bounded managed-job, port, and health summaries instead of raw ps/lsof/netstat shell commands.",
    promptGuidelines: ["Read-only and bounded.", "Use kind=managed first for process_axi jobs.", "Use kind=ports for local listening ports and process_check for focused readiness checks."],
    parameters: Type.Object({ kind: Type.Optional(Type.Union([Type.Literal("managed"), Type.Literal("ports"), Type.Literal("health")])), limit: Limit, full: Full }),
    execute: async (_id: string, p: ProcessQueryParams) => {
      const result = await runProcessQuery(p);
      return okText(formatProcessQueryResult(result), { tool: "process_query", ...result });
    },
  });

  pi.registerTool({
    name: "process_job",
    label: "Process AXI: Managed Job",
    description: "Start, stop, restart, or cleanup managed detached jobs only; supports argv arrays or package scripts with registry/logs outside the repo.",
    promptSnippet: "Use process_job for long-running local jobs. Mutations require dryRun:true or confirm:true.",
    promptGuidelines: ["Only manages jobs created by process_axi.", "Start jobs with argv arrays or package scripts; no shell strings.", "Use dryRun:true before confirm:true for mutations.", "Registry and logs live outside the repo under ~/.pi/process-axi by default."],
    parameters: Type.Object({
      action: Type.Union([Type.Literal("start"), Type.Literal("stop"), Type.Literal("restart"), Type.Literal("cleanup")]),
      jobId: Type.Optional(Type.String()),
      name: Type.Optional(Type.String()),
      argv: Type.Optional(Type.Array(Type.String())),
      script: Type.Optional(Type.String()),
      packageManager: PackageManager,
      cwd: Type.Optional(Type.String()),
      port: Type.Optional(Type.Number()),
      healthUrl: Type.Optional(Type.String()),
      healthMethod: HttpMethod,
      logPattern: Type.Optional(Type.String()),
      signal: Signal,
      removeLogs: Type.Optional(Type.Boolean()),
      dryRun: Type.Optional(Type.Boolean()),
      confirm: Type.Optional(Type.Boolean()),
    }),
    execute: async (_id: string, p: ProcessJobParams, _signal, _onUpdate, ctx) => {
      const result = await runProcessJob(p, { root: ctx?.cwd ?? process.cwd() });
      return okText(formatProcessJobResult(result), { kind: "process_job", ...result });
    },
  });

  pi.registerTool({
    name: "process_wait",
    label: "Process AXI: Wait",
    description: "Wait for managed job state, loopback TCP port, loopback local HTTP GET/HEAD, or managed log pattern readiness.",
    promptSnippet: "Use process_wait for bounded readiness waits on managed jobs, TCP ports, local HTTP, or log patterns.",
    promptGuidelines: ["Read-only wait with bounded timeout.", "HTTP waits are loopback-only; use web tools for external URLs.", "Use target=log only for managed job logs."],
    parameters: Type.Object({
      target: Type.Union([Type.Literal("job"), Type.Literal("tcp"), Type.Literal("http"), Type.Literal("log")]),
      jobId: Type.Optional(Type.String()),
      name: Type.Optional(Type.String()),
      state: Type.Optional(Type.Union([Type.Literal("running"), Type.Literal("stopped")])),
      host: Type.Optional(Type.String()),
      port: Type.Optional(Type.Number()),
      url: Type.Optional(Type.String()),
      method: HttpMethod,
      pattern: Type.Optional(Type.String()),
      regex: Type.Optional(Type.Boolean()),
      timeoutMs: Type.Optional(Type.Number()),
      intervalMs: Type.Optional(Type.Number()),
    }),
    execute: async (_id: string, p: ProcessWaitParams) => {
      const result = await waitForProcessTarget(p);
      return okText(formatProcessWaitResult(result), { kind: "process_wait", ...result });
    },
  });

  pi.registerTool({
    name: "process_logs",
    label: "Process AXI: Logs",
    description: "Bounded tail of managed job logs from the process_axi log directory.",
    promptSnippet: "Use process_logs for bounded managed job log tails instead of raw tail/cat.",
    promptGuidelines: ["Managed logs only.", "Use lines/maxChars for bounded output.", "Use process_wait target=log for readiness patterns."],
    parameters: Type.Object({ jobId: Type.Optional(Type.String()), name: Type.Optional(Type.String()), lines: Type.Optional(Type.Number()), maxChars: Type.Optional(Type.Number()), full: Full }),
    execute: async (_id: string, p: ProcessLogsParams) => {
      const result = readManagedLogTail(p);
      return okText(formatProcessLogsResult(result), { kind: "process_logs", ...result });
    },
  });

  pi.registerTool({
    name: "process_check",
    label: "Process AXI: Check",
    description: "Focused local readiness checks: TCP connect and loopback HTTP GET/HEAD only.",
    promptSnippet: "Use process_check for local TCP or loopback HTTP readiness checks; no external web fetching.",
    promptGuidelines: ["TCP checks default to 127.0.0.1.", "HTTP checks allow only http://localhost, http://127.0.0.1, or http://[::1].", "Use web_axi for external HTTP/web fetching."],
    parameters: Type.Object({ kind: Type.Union([Type.Literal("tcp"), Type.Literal("http")]), host: Type.Optional(Type.String()), port: Type.Optional(Type.Number()), url: Type.Optional(Type.String()), method: HttpMethod, timeoutMs: Type.Optional(Type.Number()) }),
    execute: async (_id: string, p: ProcessCheckParams) => {
      const result = await runProcessCheck(p);
      return okText(formatProcessCheckResult(result), { tool: "process_check", ...result });
    },
  });

  pi.registerCommand("process", { description: "Show Process AXI extension status", handler: async (_args, ctx) => ctx.ui.notify("Process AXI loaded. Use process_query, process_job, process_wait, process_logs, and process_check.", "info") });
}

export const __testing = { processShellBlockReason };
