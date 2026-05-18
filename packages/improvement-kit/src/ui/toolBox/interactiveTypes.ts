export interface ToolBoxAction {
  id: string;
  label: string;
  description?: string;
  run?: () => void | Promise<void>;
}

export interface ToolBoxInteractiveOptions {
  actions?: ToolBoxAction[];
  collapsibleSections?: boolean;
  copySummary?: () => string;
}

export interface ToolBoxInteractiveRoadmap {
  firstFeatures: Array<"section-toggles" | "action-menu" | "copy-summary" | "per-row-focus">;
  notes?: string[];
}
