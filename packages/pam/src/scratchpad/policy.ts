import type { PamScratchpadMode } from "./types";

export const PAM_SCRATCHPAD_MODE_POLICIES: Record<PamScratchpadMode, string> = {
  read: "read-only",
  verify: "verify",
  write: "repo-edit"
};

export function policyForScratchpadMode(mode: PamScratchpadMode | undefined): string | undefined {
  return mode ? PAM_SCRATCHPAD_MODE_POLICIES[mode] : undefined;
}

export function resolveScratchpadPolicy(policy: string | undefined, mode: PamScratchpadMode | undefined, fallback?: string): string | undefined {
  return policy ?? policyForScratchpadMode(mode) ?? fallback;
}
