import type { ServiceContext } from "../services/context";
import type { PamObjectProjection } from "../core/objects";
import { inspectPamObject } from "../services/projections";

export async function programMonitorProjection(serviceCtx: ServiceContext, programRunId: string): Promise<PamObjectProjection> {
  const projection = await inspectPamObject(serviceCtx, { type: "programRun", id: programRunId });
  return { ...projection, title: `Monitor · ${projection.title}` };
}
