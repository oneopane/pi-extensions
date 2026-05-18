import type { PamObjectRef, PamObjectType } from "../core/objects";
import { formatPamObjectRef, parsePamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { searchPamObjects, listPamObjects } from "../services/projections";

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }

export interface PickPamRefOptions { allowedTypes?: PamObjectType[]; query?: string; title?: string }

export async function candidatePamRefs(serviceCtx: ServiceContext, options: PickPamRefOptions = {}): Promise<PamObjectRef[]> {
  if (options.query) return (await searchPamObjects(serviceCtx, options.query, { types: options.allowedTypes, limit: 50 })).map(p => p.ref);
  const types = options.allowedTypes ?? ["run", "invocation", "programRun", "agentSessionBinding", "manifest", "agent", "program"] as PamObjectType[];
  const refs: PamObjectRef[] = [];
  for (const type of types) for (const projection of await listPamObjects(serviceCtx, type, { limit: 25 }).catch(() => [])) refs.push(projection.ref);
  return refs;
}

export async function pickPamRef(ctx: unknown, serviceCtx: ServiceContext, options: PickPamRefOptions = {}): Promise<PamObjectRef | undefined> {
  const refs = await candidatePamRefs(serviceCtx, options);
  if (!refs.length) return undefined;
  if (!hasUi(ctx) || typeof contextObject(ctx).ui?.select !== "function") return refs[0];
  const labels = refs.map(formatPamObjectRef);
  const selected = await contextObject(ctx).ui.select(options.title ?? "Select PAM object", labels);
  return typeof selected === "string" ? parsePamObjectRef(selected) : undefined;
}
