import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ImprovementKitApi } from "@oneopane/shared/improvement";
import { getImprovementKit } from "@oneopane/shared/improvement";
import { createImprovementKitRuntime } from "@oneopane/shared/improvement";
import { pamSessionAllowedRoots } from "../session-search";

export function registerPamImprovementKitDomain(pi: ExtensionAPI): ImprovementKitApi {
  const kit = getImprovementKit(pi);
  kit.feedback.registerDomain({
    id: "pam",
    displayName: "Persistent Agent Mesh",
    description: "Feedback, decisions, annotations, protocol notes, and learning proposals for PAM.",
    targetTypes: [
      { type: "run", label: "Run" },
      { type: "task", label: "Task" },
      { type: "invocation", label: "Invocation" },
      { type: "programRun", label: "Program Run" },
      { type: "agent", label: "Agent" },
      { type: "session", label: "Session" }
    ],
    categories: [
      { id: "note", label: "Note", kind: "note" },
      { id: "decision", label: "Decision", kind: "decision" },
      { id: "annotation", label: "Annotation", kind: "annotation" },
      { id: "protocol", label: "Protocol/design feedback", kind: "protocol" },
      {
        id: "iteration-control",
        label: "Iteration control",
        kind: "protocol",
        schema: {
          type: "object",
          properties: {
            workerIterations: { type: "integer", default: 0 },
            validatorIterations: { type: "integer", default: 0 },
            reason: { type: "string" }
          }
        }
      }
    ],
    defaultCategory: "note",
    defaultSeverity: "info",
    reviewPolicy: {
      approvalRequiredBeforeMutation: true,
      proposalRequiredFor: ["protocol", "iteration-control"]
    }
  });
  return kit;
}

export function createPamImprovementKitForServices(): ImprovementKitApi {
  const runtime = createImprovementKitRuntime(noopPi() as ExtensionAPI, { storeDir: process.env.IMPROVEMENT_KIT_STORE_DIR, sessionAllowedRoots: pamSessionAllowedRoots() });
  registerPamDomain(runtime.api);
  return runtime.api;
}

function registerPamDomain(kit: ImprovementKitApi): void {
  kit.feedback.registerDomain({
    id: "pam",
    displayName: "Persistent Agent Mesh",
    description: "Feedback, decisions, annotations, protocol notes, and learning proposals for PAM.",
    targetTypes: [
      { type: "run", label: "Run" },
      { type: "task", label: "Task" },
      { type: "invocation", label: "Invocation" },
      { type: "programRun", label: "Program Run" },
      { type: "agent", label: "Agent" },
      { type: "session", label: "Session" }
    ],
    categories: [
      { id: "note", label: "Note", kind: "note" },
      { id: "decision", label: "Decision", kind: "decision" },
      { id: "annotation", label: "Annotation", kind: "annotation" },
      { id: "protocol", label: "Protocol/design feedback", kind: "protocol" },
      { id: "iteration-control", label: "Iteration control", kind: "protocol" }
    ],
    defaultCategory: "note",
    defaultSeverity: "info",
    reviewPolicy: { approvalRequiredBeforeMutation: true, proposalRequiredFor: ["protocol", "iteration-control"] }
  });
}

function noopPi(): Partial<ExtensionAPI> {
  return { on() {}, registerTool() {}, registerCommand() {}, getCommands: () => [], getAllTools: () => [] } as Partial<ExtensionAPI>;
}
