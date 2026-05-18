import type { FormIssue } from "../forms/types";

export function formatIssues(issues: FormIssue[] | unknown[]): string {
  return (issues as any[]).map(issue => `${issue.path ?? "$"}: ${issue.message ?? String(issue)}`).join("\n");
}

export function formatJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
