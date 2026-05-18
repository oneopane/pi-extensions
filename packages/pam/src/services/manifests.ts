import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { InvocationRunner } from "../core/runtime/invocationRunner";
import { RuntimeRepo } from "../core/storage/runtimeRepo";
import { now, sha256Text } from "../store";
import type { InvocationManifest, PamCallAgentResult, ReplayInputSnapshot } from "../types";
import type { ServiceContext } from "./context";

export async function loadInvocationManifestService(ctx: ServiceContext, manifestId: string): Promise<InvocationManifest> {
  const path = join(ctx.store.invocationManifestsDir, `${manifestId}.json`);
  const text = await readFile(path, "utf8").catch(() => undefined);
  if (!text) throw new Error(`Unknown manifest: ${manifestId}`);
  const state = await ctx.store.load();
  const expected = state.invocations?.[manifestId]?.manifestRef?.sha256;
  const actual = sha256Text(text);
  if (expected && actual !== expected) throw new Error(`Manifest checksum mismatch for ${manifestId}`);
  return JSON.parse(text) as InvocationManifest;
}

export async function readReplayInputSnapshotService(ctx: ServiceContext, manifest: InvocationManifest): Promise<ReplayInputSnapshot | undefined> {
  const ref = manifest.replayInputRef;
  if (!ref) return undefined;
  const text = await readFile(ref.path, "utf8").catch(() => undefined);
  if (!text) throw new Error(`Replay input snapshot is missing: ${ref.path}`);
  const actual = sha256Text(text);
  if (actual !== ref.sha256) throw new Error(`Replay input snapshot checksum mismatch for ${manifest.invocationId}`);
  return JSON.parse(text) as ReplayInputSnapshot;
}

export async function manifestReplayEligibilityService(ctx: ServiceContext, manifestId: string): Promise<{ replayable: boolean; reason?: string; manifest?: InvocationManifest; replayInput?: ReplayInputSnapshot }> {
  const manifest = await loadInvocationManifestService(ctx, manifestId);
  if (!manifest.replayInputRef) return { replayable: false, reason: "Manifest has no replay input snapshot", manifest };
  const replayInput = await readReplayInputSnapshotService(ctx, manifest);
  if (replayInput.replayMode === "composite-input") return { replayable: false, reason: "Composite input replay is captured but deferred until composite definitions are resolved during replay", manifest, replayInput };
  return { replayable: true, manifest, replayInput };
}

export async function replayManifestService(ctx: ServiceContext, manifestId: string, overrides: Partial<ReplayInputSnapshot["request"]> = {}): Promise<PamCallAgentResult> {
  const eligibility = await manifestReplayEligibilityService(ctx, manifestId);
  if (!eligibility.replayable || !eligibility.replayInput) throw new Error(eligibility.reason ?? `Manifest is not replayable: ${manifestId}`);
  const sourceManifest = eligibility.manifest;
  const request = { ...eligibility.replayInput.request, ...overrides };
  const result = await new InvocationRunner(ctx.store).run({ ...request, parentInvocationId: sourceManifest?.invocationId });
  if (sourceManifest && result.invocationId) {
    const repo = new RuntimeRepo(ctx.store);
    const changed = Object.keys(overrides).filter(key => (overrides as Record<string, unknown>)[key] !== undefined);
    const reason = changed.length ? `Replay with overrides: ${changed.sort().join(", ")}` : "Replay from manifest snapshot";
    const createdAt = now();
    await repo.recordRelation({
      edgeId: `semantic:manifest:${result.invocationId}:replayed-from:${sourceManifest.invocationId}`,
      from: { type: "manifest", id: result.invocationId },
      to: { type: "manifest", id: sourceManifest.invocationId },
      relation: "replayed-from",
      createdAt,
      reason,
      metadata: { overrideKeys: changed }
    });
    await repo.recordRelation({
      edgeId: `semantic:run:${result.runId}:rerun-of:${sourceManifest.runId}`,
      from: { type: "run", id: result.runId },
      to: { type: "run", id: sourceManifest.runId },
      relation: "rerun-of",
      createdAt,
      reason,
      metadata: { sourceInvocationId: sourceManifest.invocationId, replayInvocationId: result.invocationId, overrideKeys: changed }
    });
  }
  return result;
}
