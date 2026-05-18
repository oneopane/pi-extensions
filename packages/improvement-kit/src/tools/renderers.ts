import type { FeedbackRecord } from "../types";

export function feedbackRecordSummary(record: FeedbackRecord): string {
  const target = record.target ? ` target=${record.target.type}:${record.target.id}` : "";
  return `Recorded feedback ${record.id} domain=${record.domain} category=${record.category} kind=${record.kind} severity=${record.severity}${target}`;
}
