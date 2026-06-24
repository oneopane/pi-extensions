export interface AxiItem {
  path?: string;
  line?: number;
  preview?: string;
  [key: string]: unknown;
}

export interface AxiSummary<TItem = AxiItem> {
  kind: string;
  total: number;
  items: TItem[];
  truncated?: boolean;
  query?: string;
  scope?: string;
}
