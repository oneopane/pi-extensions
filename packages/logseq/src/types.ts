export interface GraphRef {
  /** Explicit graph root. Future steps may add named graph lookup. */
  graphRoot?: string;
}

export interface ResolvedGraph {
  root: string;
  realRoot: string;
  pagesDir: string;
  journalsDir: string;
  logseqDir: string;
}

export interface ToolTextResult<TDetails extends Record<string, unknown> = Record<string, unknown>> {
  content: Array<{ type: "text"; text: string }>;
  details: TDetails;
}
