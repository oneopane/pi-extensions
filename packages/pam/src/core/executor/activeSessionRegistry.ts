import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { now, type MeshStore } from "../../store";

export const ACTIVE_SESSION_REGISTRY_VERSION = "1.0.0" as const;

export interface ActiveSessionClaim {
  workerId: string;
  backgroundId: string;
  invocationId: string;
  sessionPath?: string;
  claimedAt: string;
  heartbeatAt: string;
}

export interface ActiveSessionRegistryState {
  schemaVersion: typeof ACTIVE_SESSION_REGISTRY_VERSION;
  updatedAt: string;
  byBackgroundId: Record<string, ActiveSessionClaim>;
  bySessionPath: Record<string, ActiveSessionClaim>;
}

function registryPath(store: MeshStore): string { return join(store.dir, "daemon", "active-sessions.json"); }
function emptyState(): ActiveSessionRegistryState { const at = now(); return { schemaVersion: ACTIVE_SESSION_REGISTRY_VERSION, updatedAt: at, byBackgroundId: {}, bySessionPath: {} }; }

export async function readActiveSessionRegistry(store: MeshStore): Promise<ActiveSessionRegistryState> {
  const raw = await readFile(registryPath(store), "utf8").catch(() => undefined);
  return raw ? { ...emptyState(), ...JSON.parse(raw) } as ActiveSessionRegistryState : emptyState();
}

export class ActiveSessionRegistry {
  constructor(private readonly store: MeshStore) {}

  async claim(input: { workerId: string; backgroundId: string; invocationId: string; sessionPath?: string }): Promise<ActiveSessionClaim> {
    const state = await readActiveSessionRegistry(this.store);
    const existingBackground = state.byBackgroundId[input.backgroundId];
    if (existingBackground && existingBackground.workerId !== input.workerId) throw new Error(`PAM active background ${input.backgroundId} is already owned by ${existingBackground.workerId}`);
    if (input.sessionPath) {
      const existingSession = state.bySessionPath[input.sessionPath];
      if (existingSession && existingSession.workerId !== input.workerId) throw new Error(`PAM session ${input.sessionPath} already has live writer ${existingSession.workerId}`);
      if (existingSession && existingSession.backgroundId !== input.backgroundId) throw new Error(`PAM session ${input.sessionPath} already writes background ${existingSession.backgroundId}`);
    }
    const at = now();
    const claim: ActiveSessionClaim = { workerId: input.workerId, backgroundId: input.backgroundId, invocationId: input.invocationId, sessionPath: input.sessionPath, claimedAt: existingBackground?.claimedAt ?? at, heartbeatAt: at };
    state.byBackgroundId[input.backgroundId] = claim;
    if (input.sessionPath) state.bySessionPath[input.sessionPath] = claim;
    state.updatedAt = at;
    await this.write(state);
    return claim;
  }

  async getByBackgroundId(backgroundId: string): Promise<ActiveSessionClaim | undefined> {
    return (await readActiveSessionRegistry(this.store)).byBackgroundId[backgroundId];
  }

  async release(input: { workerId?: string; backgroundId: string }): Promise<void> {
    const state = await readActiveSessionRegistry(this.store);
    const claim = state.byBackgroundId[input.backgroundId];
    if (!claim) return;
    if (input.workerId && claim.workerId !== input.workerId) throw new Error(`PAM active background ${input.backgroundId} is owned by ${claim.workerId}, not ${input.workerId}`);
    delete state.byBackgroundId[input.backgroundId];
    if (claim.sessionPath && state.bySessionPath[claim.sessionPath]?.backgroundId === input.backgroundId) delete state.bySessionPath[claim.sessionPath];
    state.updatedAt = now();
    await this.write(state);
  }

  private async write(state: ActiveSessionRegistryState): Promise<void> {
    await mkdir(join(this.store.dir, "daemon"), { recursive: true });
    await writeFile(registryPath(this.store), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  }
}
