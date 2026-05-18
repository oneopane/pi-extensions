import type { PromptAssetRef, PromptAssetSource } from "./assets";
import type { PromptArtifactRef } from "./artifacts";
import type { PromptRenderDiagnostic } from "./diagnostics";
import type { PromptRenderManifestSchemaVersion } from "./types";

export const PROMPT_RENDERER_VERSION = "shared-prompt-v0" as const;

export interface PromptPrimitiveRenderRef {
  id: string;
  enabled: boolean;
  paramsHash?: string;
}

export interface PromptRenderTruncation {
  path?: string;
  refId?: string;
  originalBytes?: number;
  renderedBytes: number;
  maxBytes: number;
  marker?: string;
}

export interface PromptRenderManifestRootAsset {
  id: string;
  assetType: string;
  source?: PromptAssetSource;
}

export interface PromptRenderManifest {
  schemaVersion: PromptRenderManifestSchemaVersion;
  rendererVersion: string;
  rootAsset?: PromptRenderManifestRootAsset;
  inputHash?: string;
  optionsHash?: string;
  outputSha256: string;
  outputBytes: number;
  assetRefs: PromptAssetRef[];
  primitiveApplications?: PromptPrimitiveRenderRef[];
  artifactRefs: PromptArtifactRef[];
  truncations: PromptRenderTruncation[];
  diagnostics: PromptRenderDiagnostic[];
  /** Non-deterministic metadata; callers should not include this in deterministic render hashes. */
  generatedAt?: string;
}
