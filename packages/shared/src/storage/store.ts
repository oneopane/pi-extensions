import type { StoreEvent, StoreState } from "../improvement/types";
import { createStoreEvent } from "./events";
import { JsonImprovementKitBackend } from "./jsonBackend";
import { resolveStoreDir } from "./paths";

export class ImprovementKitStore {
  private backend: JsonImprovementKitBackend;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(public storeDir = resolveStoreDir()) {
    this.backend = new JsonImprovementKitBackend(storeDir);
  }

  get eventsPath(): string { return this.backend.eventsPath; }
  get statePath(): string { return this.backend.statePath; }

  init(): Promise<void> { return this.backend.init(); }
  load(): Promise<StoreState> { return this.backend.loadState(); }
  save(state: StoreState): Promise<void> { return this.backend.saveState(state); }
  readEvents(): Promise<StoreEvent[]> { return this.backend.readEvents(); }
  replay(): Promise<StoreState> { return this.backend.replay(); }

  async appendEvent<TPayload>(event: StoreEvent<TPayload>): Promise<void> {
    await this.enqueue(() => this.backend.appendEvent(event as StoreEvent));
  }

  async record<TPayload>(type: string, payload: TPayload): Promise<StoreEvent<TPayload>> {
    const event = createStoreEvent(type, payload);
    await this.appendEvent(event);
    return event;
  }

  async update<T>(label: string, fn: (state: StoreState) => Promise<T> | T): Promise<T> {
    void label;
    return this.enqueue(async () => {
      const state = await this.load();
      const result = await fn(state);
      await this.save(state);
      return result;
    });
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

const runtimeStores = new Map<string, ImprovementKitStore>();

export function getImprovementKitStore(storeDir = resolveStoreDir()): ImprovementKitStore {
  let store = runtimeStores.get(storeDir);
  if (!store) {
    store = new ImprovementKitStore(storeDir);
    runtimeStores.set(storeDir, store);
  }
  return store;
}
