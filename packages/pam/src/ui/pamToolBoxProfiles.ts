import type * as toolBox from "@oneopane/shared/toolbox";

export const PAM_CALL_ARG_PRIORITY = ["agent", "action", "kind", "topic", "target", "mode", "cwd", "runId", "invocationId", "backgroundId", "taskId", "messageId", "revisionId", "policy", "timeoutMs", "live", "includeEvents"];

export const PAM_FIELD_KEYS = ["status", "runId", "taskId", "invocationId", "backgroundId", "manifestId", "messageId", "artifactId", "failureKind", "programRunId", "nodeRunId", "checkpointId", "ledgerId", "handleId", "observationId", "bindingId", "workspaceId", "sessionId"] as const;

export type PamToolFamily = "agent" | "bg" | "registry" | "gov" | "audit" | "artifact" | "status" | "tool";
export type PamToolRendererConfig = string | { name?: string; label?: string };
export type PamToolProfile = toolBox.ToolBoxProfile & { name?: string; label: string; family: PamToolFamily };

export function toolFamilyFor(name?: string, label?: string): PamToolFamily {
  const id = `${name ?? ""} ${label ?? ""}`.toLowerCase();
  if (/governance|protocol|improve|feedback_record/.test(id)) return "gov";
  if (/pam_doctor/.test(id)) return "status";
  if (/audit|session_search|session_excerpt|schema_validate/.test(id)) return "audit";
  if (/artifact|artifacts|ref_/.test(id)) return "artifact";
  if (/registry|list_agents|show_agent|list_prompts|show_prompt|list_policies|show_policy|reload_registry|create_agent|edit_agent|approve_agent/.test(id)) return "registry";
  if (/pam_jobs|spawn_agent|agent_status|await_agent|interrupt_agent|resume_agent|background/.test(id)) return "bg";
  if (/pam_scratchpad|pam_flow|pam_run|call_agent|run_agent|run_typed|run_composite|run_parallel|chain_agents|dispatch_task/.test(id)) return "agent";
  if (/status|queue|run_show|agents/.test(id)) return "status";
  return "tool";
}

export function pamToolProfile(config?: PamToolRendererConfig): PamToolProfile {
  const label = typeof config === "string" ? config : config?.label;
  const name = typeof config === "string" ? undefined : config?.name;
  const resolvedLabel = label ?? name ?? "PAM tool";
  return { name, label: resolvedLabel, family: toolFamilyFor(name, resolvedLabel) };
}

export function familyBadge(profile: Pick<PamToolProfile, "family">): string {
  return `[${profile.family}]`;
}
