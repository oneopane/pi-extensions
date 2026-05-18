import type { FeedbackRecord } from "@oneopane/shared/improvement";

export function feedbackRecordSummary(record: FeedbackRecord): string {
  const target = record.target ? ` target=${record.target.type}:${record.target.id}` : "";
  return `Recorded feedback ${record.id} domain=${record.domain} category=${record.category} kind=${record.kind} severity=${record.severity}${target}`;
}
