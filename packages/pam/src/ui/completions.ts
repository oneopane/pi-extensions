import { readdir } from "node:fs/promises";
import { RuntimeRepo } from "../core/storage/runtimeRepo";
import { builtinPolicies } from "../sdk/policy";
import type { PamObjectRef, PamObjectType } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { executionLogForContext } from "../services/context";
import { buildDurableExecutionIndex } from "../kernel";
import { PAM_TOP_LEVEL_COMMANDS } from "./commandMetadata";
import { listProgramsService } from "../services/programs";
import { formatLoopCompletionDescription, listPamLoopRunsFromIndex } from "./loopWatchModel";

export interface AutocompleteItem {
  value: string;
  label: string;
  description?: string;
}

const OBJECT_TYPES: PamObjectType[] = ["run", "task", "invocation", "manifest", "agent", "revision", "policy", "program", "artifact", "flowGraph", "attentionItem", "programRun", "nodeRun", "checkpoint", "budgetLedger", "contextHandle", "observation", "agentSessionBinding"];

interface CompletionCacheEntry {
  ref: PamObjectRef;
  value: string;
  label: string;
  description?: string;
}

interface CompletionCache {
  refs: CompletionCacheEntry[];
  agents: AutocompleteItem[];
  prompts: AutocompleteItem[];
  policies: AutocompleteItem[];
  programs: AutocompleteItem[];
  manifests: AutocompleteItem[];
  runs: AutocompleteItem[];
  invocations: AutocompleteItem[];
  revisions: AutocompleteItem[];
  messages: AutocompleteItem[];
  tasks: AutocompleteItem[];
  artifacts: AutocompleteItem[];
  loops: AutocompleteItem[];
  updatedAt?: string;
}

const cache: CompletionCache = { refs: [], agents: [], prompts: [], policies: [], programs: [], manifests: [], runs: [], invocations: [], revisions: [], messages: [], tasks: [], artifacts: [], loops: [] };

function uniqueSorted<T extends { value: string; label: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (seen.has(item.value)) return false;
    seen.add(item.value);
    return true;
  }).sort((a, b) => a.value.localeCompare(b.value));
}

export async function refreshPamCompletionCache(ctx: ServiceContext): Promise<CompletionCache> {
  const state = await new RuntimeRepo(ctx.store).readRuntimeState();
  const agentIds = [...new Set([...Object.keys(state.agents), ...Object.keys(state.typedRegistry?.agents ?? {})])];
  const promptIds = Object.keys(state.typedRegistry?.prompts ?? {});
  const policyIds = [...new Set([...Object.keys(builtinPolicies), ...Object.keys(state.typedRegistry?.policies ?? {})])];
  const manifestIds = [...new Set([
    ...Object.keys(state.invocations ?? {}).filter(id => Boolean(state.invocations?.[id]?.manifestRef)),
    ...(await readdir(ctx.store.invocationManifestsDir).catch(() => [] as string[])).filter(name => name.endsWith(".json")).map(name => name.slice(0, -5))
  ])];
  const programs = await listProgramsService(ctx).catch(() => []);
  const durable = buildDurableExecutionIndex(await executionLogForContext(ctx).read({ branch: ctx.branch ?? "active", eventTypePrefix: "pam." }));
  const durableObjectRefs = [...durable.objectsByRef.keys()].flatMap(value => {
    const separator = value.indexOf(":");
    if (separator <= 0) return [];
    const type = value.slice(0, separator) as PamObjectType;
    const id = value.slice(separator + 1);
    return (OBJECT_TYPES as string[]).includes(type) ? [{ type, id } as PamObjectRef] : [];
  });
  const refs: PamObjectRef[] = [
    ...Object.keys(state.runs).map(id => ({ type: "run" as const, id })),
    ...Object.keys(state.tasks).map(id => ({ type: "task" as const, id })),
    ...Object.keys(state.invocations ?? {}).map(id => ({ type: "invocation" as const, id })),
    ...manifestIds.map(id => ({ type: "manifest" as const, id })),
    ...agentIds.map(id => ({ type: "agent" as const, id })),
    ...Object.keys(state.typedAgentRevisions ?? {}).map(id => ({ type: "revision" as const, id })),
    ...policyIds.map(id => ({ type: "policy" as const, id })),
    ...programs.map(program => ({ type: "program" as const, id: program.id })),
    ...Object.keys(state.artifacts).map(id => ({ type: "artifact" as const, id })),
    ...Object.keys(state.flowGraphs ?? {}).map(id => ({ type: "flowGraph" as const, id })),
    ...Object.keys(state.attentionItems ?? {}).map(id => ({ type: "attentionItem" as const, id })),
    ...durableObjectRefs
  ];

  cache.refs = uniqueSorted(refs.map(ref => {
    const value = formatPamObjectRef(ref);
    return { ref, value, label: value, description: ref.type };
  }));

  cache.agents = uniqueSorted(agentIds.map(id => ({
    value: id,
    label: id,
    description: state.typedRegistry?.agents?.[id]?.description ?? state.agents[id]?.role ?? "PAM agent"
  })));

  cache.prompts = uniqueSorted(promptIds.map(id => ({ value: id, label: id, description: state.typedRegistry?.prompts?.[id]?.description ?? "PAM prompt" })));
  cache.policies = uniqueSorted(policyIds.map(id => ({ value: id, label: id, description: state.typedRegistry?.policies?.[id]?.description ?? (builtinPolicies as any)[id]?.description ?? "PAM policy" })));
  cache.programs = uniqueSorted(programs.map(program => ({ value: program.id, label: program.id, description: `${program.kind}${program.description ? ` · ${program.description}` : ""}` })));
  cache.manifests = uniqueSorted(cache.refs.filter(entry => entry.ref.type === "manifest").map(entry => ({ value: entry.ref.id, label: entry.value, description: "manifest" })));
  cache.runs = uniqueSorted(cache.refs.filter(entry => entry.ref.type === "run").map(entry => ({ value: entry.value, label: entry.value, description: "run" })));
  cache.invocations = uniqueSorted(cache.refs.filter(entry => entry.ref.type === "invocation").map(entry => ({ value: entry.value, label: entry.value, description: "invocation" })));
  cache.revisions = uniqueSorted(cache.refs.filter(entry => entry.ref.type === "revision").map(entry => ({ value: entry.ref.id, label: entry.value, description: "revision" })));
  cache.messages = uniqueSorted(Object.values(state.agentMessages ?? {}).map((message: any) => ({ value: message.messageId, label: message.messageId, description: `${message.status}${message.subject ? ` · ${message.subject}` : ""}` })));
  cache.tasks = uniqueSorted(Object.values(state.tasks ?? {}).map((task: any) => ({ value: task.taskId, label: `task:${task.taskId}`, description: `${task.status ?? "task"}${task.agentId ? ` · ${task.agentId}` : ""}` })));
  cache.artifacts = uniqueSorted(Object.values(state.artifacts ?? {}).map((artifact: any) => ({ value: artifact.artifactId, label: `artifact:${artifact.artifactId}`, description: artifact.artifactType ?? artifact.mimeType ?? "artifact" })));
  cache.loops = listPamLoopRunsFromIndex(durable, { limit: 30, includeCompleted: true }).map(loop => ({ value: loop.ref, label: loop.ref, description: formatLoopCompletionDescription(loop) }));
  cache.updatedAt = new Date().toISOString();
  return { refs: [...cache.refs], agents: [...cache.agents], prompts: [...cache.prompts], policies: [...cache.policies], programs: [...cache.programs], manifests: [...cache.manifests], runs: [...cache.runs], invocations: [...cache.invocations], revisions: [...cache.revisions], messages: [...cache.messages], tasks: [...cache.tasks], artifacts: [...cache.artifacts], loops: [...cache.loops], updatedAt: cache.updatedAt };
}

export function getPamCompletionCache(): CompletionCache {
  return { refs: [...cache.refs], agents: [...cache.agents], prompts: [...cache.prompts], policies: [...cache.policies], programs: [...cache.programs], manifests: [...cache.manifests], runs: [...cache.runs], invocations: [...cache.invocations], revisions: [...cache.revisions], messages: [...cache.messages], tasks: [...cache.tasks], artifacts: [...cache.artifacts], loops: [...cache.loops], updatedAt: cache.updatedAt };
}

function completeCandidates(candidates: AutocompleteItem[], currentToken: string): AutocompleteItem[] | null {
  const needle = currentToken.toLowerCase();
  const filtered = candidates.filter(item => item.value.toLowerCase().startsWith(needle) || item.label.toLowerCase().includes(needle));
  return filtered.length ? filtered.slice(0, 30) : null;
}

function withPrefix(prefixTokens: string[], candidates: AutocompleteItem[], currentToken: string): AutocompleteItem[] | null {
  const prefix = prefixTokens.join(" ");
  const items = completeCandidates(candidates, currentToken)?.map(item => ({ ...item, value: `${prefix}${prefix ? " " : ""}${item.value}` })) ?? [];
  return items.length ? items : null;
}

function values(items: Array<string | [string, string]>): AutocompleteItem[] {
  return items.map(item => Array.isArray(item) ? { value: item[0], label: item[0], description: item[1] } : { value: item, label: item });
}

function flagItems(flags: string[]): AutocompleteItem[] { return flags.map(flag => ({ value: flag, label: flag, description: "flag" })); }

function completionPrefix(tokens: string[], endsWithSpace: boolean): string[] { return endsWithSpace ? tokens : tokens.slice(0, -1); }

function currentToken(tokens: string[], endsWithSpace: boolean): string { return endsWithSpace ? "" : tokens[tokens.length - 1] ?? ""; }
function previousToken(tokens: string[], endsWithSpace: boolean): string | undefined { return endsWithSpace ? tokens[tokens.length - 1] : tokens[tokens.length - 2]; }
function runIdItems(): AutocompleteItem[] { return cache.refs.filter(entry => entry.ref.type === "run").map(entry => ({ value: entry.ref.id, label: entry.value, description: "run ID" })); }
function programRunIdItems(): AutocompleteItem[] { return cache.refs.filter(entry => entry.ref.type === "programRun").map(entry => ({ value: entry.ref.id, label: entry.value, description: "ProgramRun ID" })); }
function activeWorkRefs(): CompletionCacheEntry[] { return cache.refs.filter(entry => entry.ref.type === "run" || entry.ref.type === "invocation" || entry.ref.type === "programRun" || entry.ref.type === "agentSessionBinding"); }

function refCompletions(prefixTokens: string[], current: string, flags: string[] = []): AutocompleteItem[] | null {
  if (current.startsWith("--")) return withPrefix(prefixTokens, flagItems(flags), current);
  return withPrefix(prefixTokens, [...cache.refs, ...flagItems(flags)], current);
}

const FEEDBACK_ACTIONS: Array<[string, string]> = [["note", "Record an Improvement Kit note"], ["decision", "Record an Improvement Kit decision"], ["list", "List PAM Improvement Kit feedback"], ["annotate", "Attach Improvement Kit annotation"], ["find-session", "Search bounded session evidence via Improvement Kit"], ["think", "Turn freeform feedback into Improvement Kit records"], ["protocol", "Record Improvement Kit protocol discussion"], ["iteration", "Record Improvement Kit iteration signal"], ["oracle", "Record Improvement Kit oracle question"], ["parallel", "Record Improvement Kit parallelization plan"]];
const FEEDBACK_FLAGS: Record<string, string[]> = {
  note: ["--note", "--topic", "--evidence", "--session"],
  decision: ["--topic", "--decision", "--reason", "--evidence", "--session"],
  list: ["--n", "--topic"],
  annotate: ["--note", "--labels", "--severity", "--classification", "--run", "--task", "--agent", "--artifacts", "--session"],
  "find-session": ["--query", "--root", "--since", "--limit", "--record"],
  protocol: ["--topic", "--notes", "--evidence", "--session"],
  iteration: ["--worker", "--validator", "--reason", "--session"],
  oracle: ["--kind", "--question", "--evidence", "--session"],
  parallel: ["--plan-id", "--items", "--session"]
};

function feedbackCompletions(prefixTokens: string[], current: string, previous: string | undefined, action: string | undefined, tokenCount: number, endsWithSpace: boolean): AutocompleteItem[] | null {
  if (!action || (tokenCount === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values(FEEDBACK_ACTIONS), current);
  if (previous === "--severity") return withPrefix(prefixTokens, values(["info", "warn", "error", "critical"]), current);
  if (previous === "--classification") return withPrefix(prefixTokens, values(["GAP", "FIX", "note"]), current);
  if (previous === "--kind") return withPrefix(prefixTokens, values(["decision", "architecture", "governance", "workflow"]), current);
  if (previous === "--run") return withPrefix(prefixTokens, runIdItems(), current);
  if (previous === "--task") return withPrefix(prefixTokens, cache.tasks, current);
  if (previous === "--agent") return withPrefix(prefixTokens, cache.agents, current);
  if (previous === "--artifacts") return withPrefix(prefixTokens, cache.artifacts, current);
  if (current.startsWith("--")) return withPrefix(prefixTokens, flagItems(FEEDBACK_FLAGS[action] ?? []), current);
  return null;
}

export function getPamArgumentCompletions(argumentPrefix: string): AutocompleteItem[] | null {
  const raw = argumentPrefix ?? "";
  const endsWithSpace = /\s$/.test(raw);
  const tokens = raw.trim().split(/\s+/).filter(Boolean);

  if (tokens.length === 0) return PAM_TOP_LEVEL_COMMANDS.map(command => ({ value: command.name, label: command.name, description: command.description }));

  if (tokens.length === 1 && !endsWithSpace) {
    const current = tokens[0].toLowerCase();
    const subs = PAM_TOP_LEVEL_COMMANDS.filter(command => command.name.startsWith(current) || command.name.includes(current)).map(command => ({ value: command.name, label: command.name, description: command.description }));
    return subs.length ? subs : null;
  }

  const subcommand = tokens[0];
  const prefixTokens = completionPrefix(tokens, endsWithSpace);
  const current = currentToken(tokens, endsWithSpace);

  const previous = previousToken(tokens, endsWithSpace);

  if (["inspect", "open", "topology", "timeline", "lineage"].includes(subcommand)) return refCompletions(prefixTokens, current, ["--branch", "--all-branches"]);
  if (["explain-policy"].includes(subcommand)) return refCompletions(prefixTokens, current);
  if (subcommand === "monitor") {
    if (previous === "--run") return withPrefix(prefixTokens, runIdItems(), current);
    if (current.startsWith("--")) return withPrefix(prefixTokens, flagItems(["--run"]), current);
    return withPrefix(prefixTokens, [...activeWorkRefs(), ...flagItems(["--run"])], current);
  }
  if (subcommand === "loop") {
    const action = tokens[1];
    if (!action || (tokens.length === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values([["watch", "Watch a pamLoop ProgramRun transcript"], ["list", "List active/recent pamLoop ProgramRuns"]]), current);
    if (action === "watch") return withPrefix(prefixTokens, cache.loops, current);
    if (action === "list" && current.startsWith("--")) return withPrefix(prefixTokens, flagItems(["--limit"]), current);
    return null;
  }

  if (subcommand === "scratchpad" || subcommand === "sp") {
    const action = tokens[1];
    const actions = [["preview", "Preview TypeScript scratchpad source"], ["run", "Run TypeScript scratchpad source"], ["show", "Show a scratchpad ProgramRun snapshot"]] as Array<[string, string]>;
    if (!action || (tokens.length === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values(actions), current);
    const showFlags = ["--max-bytes", "--program-run", "--programRun", "--run"];
    const runFlags = ["--source-file", "--source", "--input", "--mode", "--policy", "--timeout", "--timeout-ms", "--preview-hash", "--previewHash", "--name"];
    const previewFlags = ["--source-file", "--source", "--mode", "--policy"];
    if (previous === "--policy") return withPrefix(prefixTokens, cache.policies, current);
    if (previous === "--mode") return withPrefix(prefixTokens, values(["read", "verify", "write"]), current);
    if (previous === "--program-run" || previous === "--programRun" || previous === "--run") return withPrefix(prefixTokens, programRunIdItems(), current);
    if (action === "show") {
      if (current.startsWith("--")) return withPrefix(prefixTokens, flagItems(showFlags), current);
      return withPrefix(prefixTokens, [...programRunIdItems(), ...flagItems(showFlags)], current);
    }
    const flags = action === "preview" ? previewFlags : runFlags;
    if (current.startsWith("--") || current === "") return withPrefix(prefixTokens, flagItems(flags), current);
    return null;
  }

  if (subcommand === "help") {
    const topic = tokens[1];
    const helpGroups: Record<string, Array<string | [string, string]>> = {
      fb: FEEDBACK_ACTIONS,
      feedback: FEEDBACK_ACTIONS,
      registry: [["reload", "Reload trusted definitions"], ["agents", "List typed agents"], ["show agent", "Show a typed agent"], ["show prompt", "Show a prompt"], ["show policy", "Show a policy"], ["prompts", "List prompts"], ["policies", "List policies"], ["approve", "Approve a revision"]],
      reg: [["reload", "Reload trusted definitions"], ["agents", "List typed agents"], ["show agent", "Show a typed agent"], ["show prompt", "Show a prompt"], ["show policy", "Show a policy"], ["prompts", "List prompts"], ["policies", "List policies"], ["approve", "Approve a revision"]],
      run: [["show", "Open an existing run"], ["live", "Show live run status"]],
      audit: [["session", "Audit a Pi session"], ["run", "Audit a PAM run"], ["gates", "Evaluate gates"], ["report", "Operations report"], ["live", "Live run status"]],
      artifact: [["link", "Link artifact metadata"], ["excerpt", "Read bounded excerpt"]],
      schema: [["validate", "Validate schema/artifact/definition"]],
      policy: [["explain", "Explain policy"], ["list", "List policies"]],
      inbox: [["read", "Read a message"], ["ack", "Acknowledge a message"]],
      loop: [["watch", "Watch a pamLoop ProgramRun transcript"], ["list", "List active/recent pamLoop ProgramRuns"]],
      scratchpad: [["preview", "Preview TypeScript scratchpad source"], ["run", "Run TypeScript scratchpad source"], ["show", "Show a scratchpad ProgramRun snapshot"]],
      sp: [["preview", "Preview TypeScript scratchpad source"], ["run", "Run TypeScript scratchpad source"], ["show", "Show a scratchpad ProgramRun snapshot"]]
    };
    if ((topic === "registry" || topic === "reg") && tokens[2] === "show") return withPrefix(prefixTokens, values([["agent", "Show a typed agent"], ["prompt", "Show a prompt"], ["policy", "Show a policy"]]), current);
    if (topic && helpGroups[topic] && (endsWithSpace || tokens.length > 2)) return withPrefix(prefixTokens, values(helpGroups[topic]), current);
    return withPrefix(prefixTokens, values(["fb", "feedback", "registry", "run", "scratchpad", "sp", "refs", "audit", "artifact", "schema", "policy", "inbox", "loop", "interrupt", "resume", ...PAM_TOP_LEVEL_COMMANDS.map(c => c.name)]), current);
  }

  if (subcommand === "diff") return withPrefix(prefixTokens, cache.refs.filter(entry => entry.ref.type === "manifest" || entry.ref.type === "revision"), current);
  if (subcommand === "manifest" || subcommand === "replay") return withPrefix(prefixTokens, cache.manifests, current);
  if (subcommand === "browse" || subcommand === "list") return withPrefix(prefixTokens, OBJECT_TYPES.map(type => ({ value: type, label: type, description: "PAM object type" })), current);
  if (subcommand === "latest") return withPrefix(prefixTokens, values([["run", "Open latest run"], ["invocation", "Open latest invocation"], ["manifest", "Open latest manifest"]]), current);

  if (subcommand === "run") {
    const action = tokens[1];
    if (action === "show") return withPrefix(prefixTokens, runIdItems(), current);
    if (action === "live") return withPrefix(prefixTokens, runIdItems(), current);
    if (action === "program") {
      if (current.startsWith("--")) return withPrefix(prefixTokens, flagItems(["--path", "--input", "--policy", "--model", "--timeout", "--timeout-ms", "--mode", "--context", "--artifacts"]), current);
      return withPrefix(prefixTokens, [...cache.programs, ...flagItems(["--path", "--input", "--policy", "--model", "--timeout-ms", "--mode"])], current);
    }
    if (previous === "--policy") return withPrefix(prefixTokens, cache.policies, current);
    if (previous === "--mode") return withPrefix(prefixTokens, values(["normal", "dry-run", "shadow"]), current);
    if (current.startsWith("--")) return withPrefix(prefixTokens, flagItems(["--run", "--input", "--policy", "--model", "--timeout", "--timeout-ms", "--mode", "--context", "--artifacts"]), current);
    return withPrefix(prefixTokens, [{ value: "program", label: "program", description: "Run a PAM program" }, { value: "show", label: "show", description: "Open an existing run" }, { value: "live", label: "live", description: "Show live run audit status" }, ...cache.agents], current);
  }

  if (subcommand === "registry" || subcommand === "reg") {
    const action = tokens[1];
    if (!action || (tokens.length === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values([["reload", "Reload trusted local definitions"], ["agents", "List typed agents"], ["programs", "List PAM programs"], ["prompts", "List typed prompts"], ["policies", "List policies"], ["show", "Show a registry definition"], ["approve", "Approve an agent revision"]]), current);
    if (action === "reload") return withPrefix(prefixTokens, flagItems(["--cwd", "--project-root", "--global-root"]), current);
    if (action === "show") {
      const kind = tokens[2];
      if (!kind || (tokens.length === 3 && !endsWithSpace)) return withPrefix(prefixTokens, values(["agent", "program", "prompt", "policy"]), current);
      if (kind === "agent") return withPrefix(prefixTokens, cache.agents, current);
      if (kind === "prompt") return withPrefix(prefixTokens, cache.prompts, current);
      if (kind === "policy") return withPrefix(prefixTokens, cache.policies, current);
      if (kind === "program") return withPrefix(prefixTokens, cache.programs, current);
    }
    if (action === "programs") return withPrefix(prefixTokens, cache.programs, current);
    if (action === "approve") return withPrefix(prefixTokens, cache.revisions, current);
    return null;
  }

  if (subcommand === "agents" || subcommand === "agent") return withPrefix(prefixTokens, cache.agents, current);
  if (subcommand === "prompts") return withPrefix(prefixTokens, cache.prompts, current);
  if (subcommand === "policies") return withPrefix(prefixTokens, cache.policies, current);
  if (subcommand === "approve") return withPrefix(prefixTokens, cache.revisions, current);

  if (subcommand === "annotate") return feedbackCompletions(prefixTokens, current, previous, "annotate", 3, endsWithSpace);
  if (subcommand === "session-find") return feedbackCompletions(prefixTokens, current, previous, "find-session", 3, endsWithSpace);
  if (subcommand === "improve") return feedbackCompletions(prefixTokens, current, previous, tokens[1], tokens.length, endsWithSpace);
  if (subcommand === "protocol") {
    const action = tokens[1];
    const protocolActions = [["discuss", "Record protocol discussion"], ["iteration", "Record iteration signal"], ["oracle", "Record oracle question"], ["parallel", "Record parallelization plan"]] as Array<[string, string]>;
    if (!action || (tokens.length === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values(protocolActions), current);
    const mapped = action === "discuss" ? "protocol" : action;
    return feedbackCompletions(prefixTokens, current, previous, mapped, tokens.length, endsWithSpace);
  }

  if (subcommand === "fb" || subcommand === "feedback") return feedbackCompletions(prefixTokens, current, previous, tokens[1], tokens.length, endsWithSpace);

  if (subcommand === "audit") {
    const action = tokens[1];
    if (!action || (tokens.length === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values([["session", "Audit a Pi session"], ["run", "Audit a PAM run"], ["gates", "Evaluate audit gates"], ["report", "Generate operations report"], ["live", "Show live run projection"]]), current);
    const flags = action === "session" ? ["--session", "--out-dir"] : action === "run" ? ["--run", "--out-dir"] : action === "gates" ? ["--artifact"] : action === "report" ? ["--out-dir"] : action === "live" ? ["--run"] : [];
    if (previous === "--run") return withPrefix(prefixTokens, runIdItems(), current);
    if (current.startsWith("--") || current === "") return withPrefix(prefixTokens, flagItems(flags), current);
    return null;
  }

  if (subcommand === "artifact") {
    const action = tokens[1];
    if (!action || (tokens.length === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values([["link", "Link artifact metadata"], ["excerpt", "Read safe bounded excerpt"]]), current);
    const flags = action === "link" ? ["--path", "--id", "--type", "--mime"] : ["--path", "--id", "--max-bytes", "--sha256", "--verify-sha256"];
    if (previous === "--id") return withPrefix(prefixTokens, cache.artifacts, current);
    if (current.startsWith("--")) return withPrefix(prefixTokens, flagItems(flags), current);
    if (action === "excerpt") return withPrefix(prefixTokens, cache.artifacts, current);
    return null;
  }

  if (subcommand === "schema") {
    const action = tokens[1];
    if (action?.startsWith("--")) return withPrefix(prefixTokens, flagItems(["--schema", "--artifact", "--definition"]), current);
    if (!action || (tokens.length === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values([["validate", "Validate schema/artifact/definition"]]), current);
    if (current.startsWith("--")) return withPrefix(prefixTokens, flagItems(["--schema", "--artifact", "--definition"]), current);
    return null;
  }

  if (subcommand === "dispatch") {
    if (previous === "--task") return withPrefix(prefixTokens, cache.tasks, current);
    return withPrefix(prefixTokens, flagItems(["--task", "--dry-run", "--timeout-ms"]), current);
  }

  if (subcommand === "policy") {
    const action = tokens[1];
    if (!action || (tokens.length === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values([["explain", "Explain policy decisions for a ref"], ["list", "List policy definitions"]]), current);
    if (action === "explain") return refCompletions(prefixTokens, current);
    if (action === "list") return withPrefix(prefixTokens, cache.policies, current);
    return null;
  }

  if (subcommand === "inbox") {
    const action = tokens[1];
    if (!action || (tokens.length === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values([["read", "Read a message"], ["ack", "Acknowledge a message"]]), current);
    if (action === "read" || action === "ack") return withPrefix(prefixTokens, cache.messages, current);
    return null;
  }

  if (subcommand === "interrupt") {
    if (previous === "--mode") return withPrefix(prefixTokens, values(["soft", "hard"]), current);
    if (current.startsWith("--")) return withPrefix(prefixTokens, flagItems(["--mode", "--reason"]), current);
    return withPrefix(prefixTokens, [...activeWorkRefs(), ...flagItems(["--mode", "--reason"])], current);
  }

  if (subcommand === "resume") {
    if (current.startsWith("--")) return withPrefix(prefixTokens, flagItems(["--timeout-ms"]), current);
    if (tokens.length <= 2 || (tokens.length === 3 && !endsWithSpace)) return withPrefix(prefixTokens, [...activeWorkRefs(), ...flagItems(["--timeout-ms"])], current);
    return null;
  }

  if (subcommand === "action") return null;

  if (subcommand === "program") {
    const action = tokens[1];
    if (!action || (tokens.length === 2 && !endsWithSpace)) return withPrefix(prefixTokens, values([["run", "Run a PAM program"]]), current);
    if (action === "run") return withPrefix(prefixTokens, cache.programs, current);
  }

  return null;
}
