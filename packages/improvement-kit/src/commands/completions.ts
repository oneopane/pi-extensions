export const feedbackCommandActions = ["note", "decision", "annotate", "protocol", "list", "find-session", "think", "domains", "import-pam", "propose", "candidates", "proposals"] as const;

export function feedbackCommandCompletions(prefix: string): Array<{ value: string; label: string; description?: string }> | null {
  const normalized = prefix.trimStart();
  if (normalized.includes(" ")) return null;
  const items = feedbackCommandActions
    .filter(action => action.startsWith(normalized))
    .map(action => ({ value: action, label: action, description: `/fb ${action}` }));
  return items.length ? items : null;
}
