import { AsyncLocalStorage } from "node:async_hooks";
import type { MeshStore } from "../store";
import { MeshStoreExecutionLog, type PamExecutionLog, type PamBranchReadMode } from "../kernel";

export interface ServiceContext { store: MeshStore; executionLog?: PamExecutionLog; branch?: PamBranchReadMode }
export type ServiceContextOptions = Omit<ServiceContext, "store">;

const ambientServiceContext = new AsyncLocalStorage<ServiceContextOptions>();

export function currentServiceContextOptions(): ServiceContextOptions { return ambientServiceContext.getStore() ?? {}; }
export function withServiceContextOptions<T>(options: ServiceContextOptions, run: () => T): T {
  const parent = currentServiceContextOptions();
  return ambientServiceContext.run({ ...parent, ...options }, run);
}
export function serviceContext(store: MeshStore, options: ServiceContextOptions = {}): ServiceContext { return { store, ...currentServiceContextOptions(), ...options }; }
export function executionLogForContext(ctx: ServiceContext): PamExecutionLog { return ctx.executionLog ?? new MeshStoreExecutionLog(ctx.store); }
