import type { PamObjectRef, PamObjectType } from "./types";

const REF_TYPES: ReadonlySet<PamObjectType> = new Set([
  "run",
  "task",
  "invocation",
  "manifest",
  "agent",
  "revision",
  "policy",
  "artifact",
  "flowGraph",
  "attentionItem",
  "program",
  "programRun",
  "nodeRun",
  "checkpoint",
  "budgetLedger",
  "contextHandle",
  "observation",
  "agentSessionBinding",
  "loopRun",
  "recursiveWorkspace"
]);

const REF_ALIASES: Record<string, PamObjectType> = {
  r: "run",
  run: "run",
  t: "task",
  task: "task",
  i: "invocation",
  invocation: "invocation",
  m: "manifest",
  manifest: "manifest",
  a: "agent",
  agent: "agent",
  rev: "revision",
  revision: "revision",
  p: "policy",
  policy: "policy",
  art: "artifact",
  artifact: "artifact",
  fg: "flowGraph",
  flowGraph: "flowGraph",
  flowgraph: "flowGraph",
  attn: "attentionItem",
  attentionItem: "attentionItem",
  attentionitem: "attentionItem",
  prog: "program",
  program: "program",
  pr: "programRun",
  programRun: "programRun",
  programrun: "programRun",
  nr: "nodeRun",
  nodeRun: "nodeRun",
  noderun: "nodeRun",
  cp: "checkpoint",
  checkpoint: "checkpoint",
  budget: "budgetLedger",
  budgetLedger: "budgetLedger",
  budgetledger: "budgetLedger",
  ch: "contextHandle",
  contextHandle: "contextHandle",
  contexthandle: "contextHandle",
  obs: "observation",
  observation: "observation",
  asb: "agentSessionBinding",
  agentSessionBinding: "agentSessionBinding",
  agentsessionbinding: "agentSessionBinding",
  lr: "loopRun",
  loopRun: "loopRun",
  looprun: "loopRun",
  rw: "recursiveWorkspace",
  recursiveWorkspace: "recursiveWorkspace",
  recursiveworkspace: "recursiveWorkspace"
};

function refTypeForPrefix(prefix: string): PamObjectType | undefined {
  return REF_ALIASES[prefix] ?? (REF_TYPES.has(prefix as PamObjectType) ? prefix as PamObjectType : undefined);
}

export function parsePamObjectRef(input: string): PamObjectRef | undefined {
  const trimmed = input.trim();
  const separator = trimmed.indexOf(":");
  if (separator <= 0 || separator === trimmed.length - 1) return undefined;

  const prefix = trimmed.slice(0, separator);
  const id = trimmed.slice(separator + 1).trim();
  if (!id) return undefined;

  const type = refTypeForPrefix(prefix);
  if (!type) return undefined;
  return { type, id } as PamObjectRef;
}

export function formatPamObjectRef(ref: PamObjectRef): string {
  return `${ref.type}:${ref.id}`;
}

export function refEquals(a: PamObjectRef, b: PamObjectRef): boolean {
  return a.type === b.type && a.id === b.id;
}
