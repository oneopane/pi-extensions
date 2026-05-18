import type { BackgroundInvocation } from "../../types";
import type { MeshStore } from "../../store";
import { RuntimeRepo } from "../storage/runtimeRepo";
import { reconcileBackgroundInvocation } from "../runtime/backgroundReconciler";
import { ActiveSessionRegistry, readActiveSessionRegistry } from "./activeSessionRegistry";

export interface PamDaemonRecoveryResult {
  daemonId: string;
  releasedClaims: Array<{ backgroundId: string; previousWorkerId: string }>;
  reconciled: Array<{ backgroundId: string; status: BackgroundInvocation["status"]; reason?: string }>;
}

export async function recoverPamDaemonState(store: MeshStore, daemonId: string): Promise<PamDaemonRecoveryResult> {
  const repo = new RuntimeRepo(store);
  const registry = new ActiveSessionRegistry(store);
  const state = await readActiveSessionRegistry(store);
  const releasedClaims: PamDaemonRecoveryResult["releasedClaims"] = [];
  for (const claim of Object.values(state.byBackgroundId)) {
    if (claim.workerId === daemonId) continue;
    await registry.release({ backgroundId: claim.backgroundId });
    releasedClaims.push({ backgroundId: claim.backgroundId, previousWorkerId: claim.workerId });
  }

  const reconciled: PamDaemonRecoveryResult["reconciled"] = [];
  for (const background of await repo.listBackgroundInvocations()) {
    if (["succeeded", "failed", "blocked", "cancelled"].includes(background.status)) continue;
    const result = await reconcileBackgroundInvocation(store, background, {
      staleMs: Number(process.env.PAM_DAEMON_RECOVERY_STALE_MS ?? process.env.PAM_BACKGROUND_RECONCILE_STALE_MS ?? "30000"),
      queuedStaleMs: Number(process.env.PAM_DAEMON_RECOVERY_QUEUED_MS ?? process.env.PAM_BACKGROUND_RECONCILE_QUEUED_MS ?? "30000")
    });
    if (result.changed) reconciled.push({ backgroundId: result.background.backgroundId, status: result.background.status, reason: result.reason });
  }

  await store.record("pam.daemon.recovery", [{ daemonId, releasedClaims, reconciled }], { inputs: [{ daemonId, releasedClaimCount: releasedClaims.length, reconciledCount: reconciled.length }] });
  return { daemonId, releasedClaims, reconciled };
}
