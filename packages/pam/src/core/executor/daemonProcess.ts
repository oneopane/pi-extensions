import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { now, type MeshStore } from "../../store";

export const PAM_DAEMON_METADATA_VERSION = "1.0.0" as const;

export interface PamDaemonProcessMetadata {
  schemaVersion: typeof PAM_DAEMON_METADATA_VERSION;
  daemonId: string;
  endpoint: string;
  pid: number;
  hostname: string;
  storeDir: string;
  startedAt: string;
  heartbeatAt: string;
}

export interface PamDaemonLeaseOptions {
  daemonId?: string;
  endpoint: string;
  checkPid?: (pid: number) => boolean;
  staleMs?: number;
}

export function pamDaemonDir(store: MeshStore): string { return join(store.dir, "daemon"); }
export function pamDaemonMetadataPath(store: MeshStore): string { return join(pamDaemonDir(store), "process.json"); }

function defaultPidAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error: any) { return error?.code === "EPERM"; }
}

export async function readPamDaemonMetadata(store: MeshStore): Promise<PamDaemonProcessMetadata | undefined> {
  const raw = await readFile(pamDaemonMetadataPath(store), "utf8").catch(() => undefined);
  return raw ? JSON.parse(raw) as PamDaemonProcessMetadata : undefined;
}

export class PamDaemonLease {
  readonly daemonId: string;
  private readonly endpoint: string;
  private readonly checkPid: (pid: number) => boolean;
  private readonly staleMs: number;

  constructor(private readonly store: MeshStore, options: PamDaemonLeaseOptions) {
    this.daemonId = options.daemonId ?? `pam-daemon-${randomUUID()}`;
    this.endpoint = options.endpoint;
    this.checkPid = options.checkPid ?? defaultPidAlive;
    this.staleMs = options.staleMs ?? Number(process.env.PAM_DAEMON_STALE_MS ?? "30000");
  }

  async heartbeat(): Promise<PamDaemonProcessMetadata> {
    const existing = await readPamDaemonMetadata(this.store).catch(() => undefined);
    const at = now();
    const metadata: PamDaemonProcessMetadata = {
      schemaVersion: PAM_DAEMON_METADATA_VERSION,
      daemonId: this.daemonId,
      endpoint: this.endpoint,
      pid: process.pid,
      hostname: hostname(),
      storeDir: this.store.dir,
      startedAt: existing?.daemonId === this.daemonId ? existing.startedAt : at,
      heartbeatAt: at
    };
    await mkdir(pamDaemonDir(this.store), { recursive: true });
    await writeFile(pamDaemonMetadataPath(this.store), `${JSON.stringify(metadata, null, 2)}\n`, { mode: 0o600 });
    return metadata;
  }

  async assertSingleOwner(): Promise<PamDaemonProcessMetadata> {
    const existing = await readPamDaemonMetadata(this.store);
    if (!existing) return this.heartbeat();
    const age = Date.now() - Date.parse(existing.heartbeatAt);
    const stale = !Number.isFinite(age) || age > this.staleMs;
    const pidAlive = this.checkPid(existing.pid);
    if (existing.daemonId === this.daemonId || stale || !pidAlive) {
      const reason = existing.daemonId === this.daemonId ? "refresh" : stale ? "stale" : "dead-pid";
      const next = await this.heartbeat();
      if (reason !== "refresh") await this.store.record("pam.daemon.lease_taken", [{ previousDaemonId: existing.daemonId, previousPid: existing.pid, daemonId: next.daemonId, pid: next.pid, reason, previousHeartbeatAt: existing.heartbeatAt, heartbeatAt: next.heartbeatAt }], { inputs: [{ daemonId: next.daemonId, endpoint: next.endpoint, reason }] });
      return next;
    }
    throw new Error(`PAM daemon lease is held by ${existing.daemonId} pid=${existing.pid}; refusing second daemon for ${this.store.dir}`);
  }
}

export async function discoverPamDaemonEndpoint(store: MeshStore, options: { checkPid?: (pid: number) => boolean; staleMs?: number } = {}): Promise<string | undefined> {
  const metadata = await readPamDaemonMetadata(store);
  if (!metadata) return undefined;
  const age = Date.now() - Date.parse(metadata.heartbeatAt);
  const staleMs = options.staleMs ?? Number(process.env.PAM_DAEMON_STALE_MS ?? "30000");
  if (!Number.isFinite(age) || age > staleMs) return undefined;
  if (!(options.checkPid ?? defaultPidAlive)(metadata.pid)) return undefined;
  return metadata.endpoint;
}
