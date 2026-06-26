import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { serviceContext } from "../services";
import { store, withPamToolServiceContext } from "../registerSupport";
import { pamToolRenderers } from "../ui/renderers";
import { PamArtifactsParams, PamDoctorParams, PamFlowParams, PamJobsParams, PamRegistryParams, PamRunParams, PamScratchpadParams } from "./schemas";
import { pamJobsFacadeService } from "./jobsFacade";
import { pamRunFacadeService } from "./runFacade";
import { pamRegistryFacadeService } from "./registryFacade";
import { pamFlowFacadeService } from "./flowFacade";
import { pamScratchpadFacadeService } from "./scratchpadFacade";
import { pamArtifactsFacadeService } from "./artifactsFacade";
import { pamDoctorFacadeService } from "./doctorFacade";

export function registerFacadeTools(pi: ExtensionAPI): void {
  const registerPamTool = (tool: any) => {
    const execute = typeof tool.execute === "function"
      ? async (...args: any[]) => withPamToolServiceContext(args[4], () => tool.execute(...args))
      : tool.execute;
    pi.registerTool({ ...pamToolRenderers({ name: tool.name, label: tool.label ?? tool.name }), ...tool, execute });
  };

  registerPamTool({
    name: "pam_run",
    label: "PAM Run",
    description: "Compact facade for running one PAM typed agent, composite, or durable freeform agent, sync or background.",
    parameters: PamRunParams,
    async execute(_toolCallId: string, params: any) {
      return pamRunFacadeService(serviceContext(store()), params);
    },
    promptSnippet: "Use pam_run for one agent/composite. Use pam_scratchpad for ad hoc multi-step scratch orchestration, pam_flow for reusable/generated flow work, and pam_jobs to manage background runs.",
    promptGuidelines: ["Use JSON input for typed schema-validated runs.", "Use text input or inputMode=text for freeform durable agent calls.", "Set execution=background for nonblocking work, then use pam_jobs with the returned handle."]
  });

  registerPamTool({
    name: "pam_scratchpad",
    label: "PAM Scratchpad",
    description: "Preview, run, or show explicit constrained TypeScript scratchpads for ad hoc multi-step PAM orchestration; source may be inline or read from sourcePath.",
    parameters: PamScratchpadParams,
    async execute(_toolCallId: string, params: any, _signal: unknown, onUpdate?: (result: any) => void) {
      return pamScratchpadFacadeService(serviceContext(store()), params, { onUpdate });
    },
    promptSnippet: "Use pam_scratchpad for ad hoc multi-step scratch work. Preview before running when possible; pass inline source or sourcePath for a local TypeScript file exporting default async function run(ctx).",
    promptGuidelines: ["ctx.agent calls existing PAM typed/composite/freeform targets through FlowRuntime.call; default policy is read-only unless policy is set.", "Use ctx.phase, ctx.log, and ctx.evidence for durable observations with refs, not raw embedded outputs.", "Promote reusable or generated workflows to pam_flow drafts/programs later; do not use pam_scratchpad as a compatibility layer for the workflows package."]
  });

  registerPamTool({
    name: "pam_flow",
    label: "PAM Flow",
    description: "Preview, run, or draft TypeScript PAM workflows, optionally compiled from natural language.",
    parameters: PamFlowParams,
    async execute(_toolCallId: string, params: any) {
      return pamFlowFacadeService(serviceContext(store()), params);
    },
    promptSnippet: "Use pam_flow for generated/reusable workflow preview, run, or draft work. Use pam_scratchpad for one-off ad hoc multi-step scratch orchestration and pam_run for simple single-agent calls.",
    promptGuidelines: ["Prefer action=preview before action=run for mode=natural.", "Use action=draft when the workflow should become a reusable approved composite agent.", "Do not use pam_flow for simple one-agent execution; use pam_run instead."]
  });

  registerPamTool({
    name: "pam_registry_compact",
    label: "PAM Registry Compact",
    description: "Compact facade for registry reload, route, list, show, validate, and optional starter-pack install actions.",
    parameters: PamRegistryParams,
    async execute(_toolCallId: string, params: any) {
      return pamRegistryFacadeService(serviceContext(store()), params);
    },
    promptSnippet: "Use pam_registry_compact to route, list, show, reload, or validate PAM typed definitions compactly. Use list-starter-packs/install-starter-pack only when optional userspace starter templates are explicitly desired. Existing pam_registry remains available.",
  });

  registerPamTool({
    name: "pam_artifacts",
    label: "PAM Artifacts",
    description: "Compact facade for PAM refs, audit, schema validation, bounded session evidence helpers, and read-only run evidence summaries.",
    parameters: PamArtifactsParams,
    async execute(_toolCallId: string, params: any) { return pamArtifactsFacadeService(serviceContext(store()), params); },
    promptSnippet: "Use pam_artifacts for bounded refs, audits, schema checks, session evidence, and run-evidence instead of granular artifact/debug tools."
  });

  registerPamTool({
    name: "pam_doctor",
    label: "PAM Doctor",
    description: "Compact read-only PAM diagnostics for registry, agents, workflows, policy, storage, runtime, daemon, sessions, artifacts, audit, and UI readiness.",
    parameters: PamDoctorParams,
    async execute(_toolCallId: string, params: any) {
      return pamDoctorFacadeService(serviceContext(store()), params);
    },
    promptSnippet: "Use pam_doctor for read-only PAM setup/runtime/registry diagnostics before debugging orchestration failures. Prefer format=summary unless detailed evidence is needed.",
  });

  registerPamTool({
    name: "pam_jobs",
    label: "PAM Jobs",
    description: "Compact facade for PAM background work: list, show, await, logs, cancel, and reconcile durable jobs.",
    parameters: PamJobsParams,
    async execute(_toolCallId: string, params: any) {
      return pamJobsFacadeService(serviceContext(store()), params);
    },
    promptSnippet: "Use pam_jobs to inspect and control background PAM work through one compact surface.",
    promptGuidelines: [
      "Use action=list for active/recent work and queue state.",
      "Use action=show or action=await with id plus idKind when you know the handle type.",
      "Use action=logs for bounded process-axi managed logs plus durable status/event/result refs when available.",
      "Use action=cancel for best-effort cancellation; PAM does not roll back completed tool/file side effects.",
      "Use action=reconcile when you need status lookup plus background reconciliation metadata."
    ]
  });
}
