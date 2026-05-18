import type { Json } from "./types";

export type PromptAssetType = "recipe" | "snippet" | "primitive-pack";
export type PromptAssetScope = "builtin" | "global" | "project" | "env" | "memory";

export interface PromptAssetBase {
  schemaVersion: string;
  assetType: PromptAssetType;
  id: string;
  label?: string;
  description?: string;
  tags?: string[];
  metadata?: Record<string, Json>;
}

export interface PromptAssetSource {
  scope: PromptAssetScope;
  path?: string;
  uri?: string;
  sha256?: string;
  loadedAt?: string;
}

export interface PromptLoadedAsset<TAsset extends PromptAssetBase = PromptAssetBase> {
  asset: TAsset;
  source?: PromptAssetSource;
}

export interface PromptAssetRef {
  id: string;
  assetType?: PromptAssetType;
  source?: PromptAssetSource;
  sha256?: string;
}

export function isPromptAssetBase(value: unknown): value is PromptAssetBase {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.schemaVersion === "string"
    && typeof candidate.assetType === "string"
    && typeof candidate.id === "string";
}
