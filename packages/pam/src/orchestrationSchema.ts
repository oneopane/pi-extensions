import type { Json } from "./core/types/runtime";

export const ORCHESTRATION_SCHEMA_VERSION = "1.0.0";
export const ORCHESTRATION_ARTIFACT_TYPE = "pamOrchestration";

export interface OrchestrationDiagnostic { path: string; message: string }
export interface OrchestrationDocument { schemaVersion: string; artifactType: "pamOrchestration"; artifactId?: string; runId?: string; agents: Json[]; tasks: Json[]; runs?: Json[]; policies?: Json[]; artifacts?: Json[]; attachments?: Json[]; gates?: Json[]; contextPackets?: Json[]; operations?: Json[] }

function isObject(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }

export function parseYamlOrJsonOrchestration(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return JSON.parse(trimmed);
  const root: Record<string, unknown> = {};
  let currentArrayKey: string | undefined;
  let currentItem: Record<string, unknown> | undefined;
  for (const rawLine of text.split(/\r?\n/)) {
    const noComment = rawLine.replace(/\s+#.*$/, "");
    if (!noComment.trim() || noComment.trim() === "---") continue;
    const top = /^(\w[\w-]*):\s*(.*)$/.exec(noComment);
    if (top && !rawLine.startsWith(" ")) {
      currentItem = undefined;
      const [, key, value] = top;
      if (value === "") { root[key] = []; currentArrayKey = key; }
      else { root[key] = parseScalar(value); currentArrayKey = undefined; }
      continue;
    }
    const item = /^\s*-\s*(.*)$/.exec(noComment);
    if (item && currentArrayKey) {
      const arr = root[currentArrayKey] as unknown[];
      currentItem = {};
      arr.push(currentItem);
      const inline = item[1];
      if (inline) assignKeyValue(currentItem, inline);
      continue;
    }
    const nested = /^\s+(\w[\w-]*):\s*(.*)$/.exec(noComment);
    if (nested && currentItem) currentItem[nested[1]] = parseScalar(nested[2]);
  }
  return root;
}

function assignKeyValue(target: Record<string, unknown>, text: string): void { const idx = text.indexOf(":"); if (idx > 0) target[text.slice(0, idx).trim()] = parseScalar(text.slice(idx + 1).trim()); }
function parseScalar(value: string): unknown { if (value === "true") return true; if (value === "false") return false; if (/^-?\d+$/.test(value)) return Number(value); if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) return value.slice(1, -1); if (value.startsWith("[") && value.endsWith("]")) return value.slice(1, -1).split(",").map(v => String(parseScalar(v.trim()))).filter(Boolean); return value; }
function validateTask(task: unknown, path: string, errors: string[]): void { if (!isObject(task)) errors.push(`${path}: expected object`); else { if (typeof task.id !== "string") errors.push(`${path}.id: missing string`); if (typeof task.agent !== "string") errors.push(`${path}.agent: missing string`); if (typeof task.prompt !== "string") errors.push(`${path}.prompt: missing string`); } }
function validateContextPacket(packet: unknown, path: string, errors: string[]): void {
  if (!isObject(packet)) { errors.push(`${path}: expected object`); return; }
  if (packet.schemaVersion !== "1.0.0") errors.push(`${path}.schemaVersion: expected 1.0.0`);
  if (packet.artifactType !== "pamContextPacket") errors.push(`${path}.artifactType: expected pamContextPacket`);
  if (!Array.isArray(packet.items)) { errors.push(`${path}.items: expected array`); return; }
  for (const [i, item] of packet.items.entries()) {
    const ip = `${path}.items[${i}]`;
    if (!isObject(item)) { errors.push(`${ip}: expected object`); continue; }
    if (!["sourceExcerpt", "diff", "commandOutput", "agentSummary", "parentAssumption"].includes(String(item.itemType))) errors.push(`${ip}.itemType: invalid context packet item type`);
    if (typeof item.content !== "string") errors.push(`${ip}.content: missing string`);
    if ((item.itemType === "sourceExcerpt" || item.itemType === "diff") && (!item.path || !item.generatedAt || !item.contentHash || !item.freshness)) errors.push(`${ip}: sourceExcerpt/diff requires path, generatedAt, contentHash, freshness`);
  }
}
function validateOperation(operation: unknown, path: string, errors: string[]): void {
  if (!isObject(operation)) { errors.push(`${path}: expected object`); return; }
  if (typeof operation.id !== "string") errors.push(`${path}.id: missing string`);
  const type = operation.type;
  if (!["pam_run_agent", "pam_run_parallel", "pam_chain_agents"].includes(String(type))) errors.push(`${path}.type: invalid operation type`);
  if (type === "pam_run_agent") { if (typeof operation.agent !== "string") errors.push(`${path}.agent: required for pam_run_agent`); if (typeof operation.task !== "string") errors.push(`${path}.task: required for pam_run_agent`); }
  if (type === "pam_run_parallel") { if (!Array.isArray(operation.tasks) || operation.tasks.length === 0) errors.push(`${path}.tasks: non-empty array required for pam_run_parallel`); else operation.tasks.forEach((t, i) => validateTask(t, `${path}.tasks[${i}]`, errors)); }
  if (type === "pam_chain_agents") { if (!Array.isArray(operation.chain) || operation.chain.length === 0) errors.push(`${path}.chain: non-empty array required for pam_chain_agents`); else operation.chain.forEach((t, i) => validateTask(t, `${path}.chain[${i}]`, errors)); }
}

export function validateOrchestrationDocument(value: unknown): { ok: boolean; document?: OrchestrationDocument; errors: string[] } {
  const errors: string[] = [];
  if (!isObject(value)) return { ok: false, errors: ["$: expected orchestration object"] };
  if (value.schemaVersion !== ORCHESTRATION_SCHEMA_VERSION) errors.push(`$.schemaVersion: expected ${ORCHESTRATION_SCHEMA_VERSION}`);
  if (value.artifactType !== ORCHESTRATION_ARTIFACT_TYPE) errors.push(`$.artifactType: expected ${ORCHESTRATION_ARTIFACT_TYPE}`);
  for (const key of ["agents", "tasks"] as const) if (!Array.isArray(value[key])) errors.push(`$.${key}: expected array`);
  for (const [i, agent] of (Array.isArray(value.agents) ? value.agents : []).entries()) { if (!isObject(agent)) errors.push(`$.agents[${i}]: expected object`); else { if (typeof agent.id !== "string") errors.push(`$.agents[${i}].id: missing string`); if (typeof agent.role !== "string") errors.push(`$.agents[${i}].role: missing string`); } }
  for (const [i, task] of (Array.isArray(value.tasks) ? value.tasks : []).entries()) validateTask(task, `$.tasks[${i}]`, errors);
  for (const [i, packet] of (Array.isArray(value.contextPackets) ? value.contextPackets : []).entries()) validateContextPacket(packet, `$.contextPackets[${i}]`, errors);
  for (const [i, operation] of (Array.isArray(value.operations) ? value.operations : []).entries()) validateOperation(operation, `$.operations[${i}]`, errors);
  return { ok: errors.length === 0, document: errors.length ? undefined : value as unknown as OrchestrationDocument, errors };
}
