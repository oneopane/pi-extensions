import type { AgentRecord, MeshTask } from "./types";
import { MeshStore } from "./store";
import { runModelExecutor, type PiDispatchOptions, type PiDispatchResult } from "./core/runtime/modelExecutor";

export type { PiDispatchOptions, PiDispatchResult } from "./core/runtime/modelExecutor";

export async function dispatchTask(store: MeshStore, task: MeshTask, agent: AgentRecord, options: PiDispatchOptions = {}): Promise<PiDispatchResult> {
  return runModelExecutor(store, task, agent, options);
}
