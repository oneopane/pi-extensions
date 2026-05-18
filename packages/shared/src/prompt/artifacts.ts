export type PromptArtifactRefType = "inline" | "file" | "session" | "artifact" | "context";
export type PromptArtifactTrust = "trusted" | "untrusted";
export type PromptArtifactIncludeMode = "metadata" | "content";

export interface PromptArtifactRef {
  type: PromptArtifactRefType;
  id?: string;
  path?: string;
  uri?: string;
  title?: string;
  mimeType?: string;
  sha256?: string;
  sizeBytes?: number;
  trust?: PromptArtifactTrust;
  /** Only for small inline snippets. Large content should stay external and be read through a resolver. */
  content?: string;
  maxBytes?: number;
}

export interface PromptResolvedArtifact {
  ref: PromptArtifactRef;
  content?: string;
  mimeType?: string;
  sha256?: string;
  sizeBytes?: number;
  truncated?: boolean;
}
