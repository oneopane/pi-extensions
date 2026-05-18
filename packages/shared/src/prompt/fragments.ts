import type { PromptArtifactIncludeMode, PromptArtifactRef } from "./artifacts";
import type { PromptCondition } from "./conditions";

export type PromptMaterialFragment =
  | PromptTextFragment
  | PromptRefFragment
  | PromptSectionFragment
  | PromptComposeFragment
  | PromptJoinFragment
  | PromptFirstAvailableFragment
  | PromptDedupeFragment
  | PromptTruncateFragment
  | PromptArtifactFragment
  | PromptConditionalFragment;

/** Compatibility alias for callers that import from the shared prompt package explicitly. */
export type PromptFragment = PromptMaterialFragment;

export interface PromptTextFragment {
  kind: "text";
  text: string;
}

export interface PromptRefFragment {
  kind: "ref";
  id: string;
  optional?: boolean;
}

export interface PromptSectionFragment {
  kind: "section";
  title: string;
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  fragments: PromptMaterialFragment[];
}

export interface PromptComposeFragment {
  kind: "compose";
  fragments: PromptMaterialFragment[];
  separator?: string;
}

export interface PromptJoinFragment {
  kind: "join";
  fragments: PromptMaterialFragment[];
  separator: string;
}

export interface PromptFirstAvailableFragment {
  kind: "firstAvailable";
  fragments: PromptMaterialFragment[];
}

export interface PromptDedupeFragment {
  kind: "dedupe";
  fragments: PromptMaterialFragment[];
}

export interface PromptTruncateFragment {
  kind: "truncate";
  maxBytes: number;
  marker?: string;
  fragment: PromptMaterialFragment;
}

export interface PromptArtifactFragment {
  kind: "artifact";
  ref: PromptArtifactRef;
  include?: PromptArtifactIncludeMode;
  maxBytes?: number;
}

export interface PromptConditionalFragment {
  kind: "when";
  condition: PromptCondition;
  fragment: PromptMaterialFragment;
}
