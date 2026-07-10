import { Type } from "typebox";

const IdKind = Type.Union([Type.Literal("auto"), Type.Literal("backgroundId"), Type.Literal("invocationId"), Type.Literal("runId"), Type.Literal("taskId")]);
const ExecutionMode = Type.Union([Type.Literal("sync"), Type.Literal("background")]);
const InputMode = Type.Union([Type.Literal("auto"), Type.Literal("text"), Type.Literal("json")]);
const ContextMode = Type.Union([Type.Literal("fresh"), Type.Literal("fork")]);
const FlowMode = Type.Union([Type.Literal("natural"), Type.Literal("typescript")]);
const ScratchpadMode = Type.Union([Type.Literal("read"), Type.Literal("verify"), Type.Literal("write")], { description: "Scratchpad policy alias: read→read-only, verify→verify, write→repo-edit. This selects a PAM policy; it is not a sandbox boundary." });
const RegistryKind = Type.Union([Type.Literal("agent"), Type.Literal("composite"), Type.Literal("prompt"), Type.Literal("policy"), Type.Literal("workflow"), Type.Literal("starter-pack")]);

const RunCommon = {
  target: Type.String({ description: "Typed/composite/durable PAM target to run." }),
  input: Type.Optional(Type.Union([Type.String(), Type.Any()])),
  inputMode: Type.Optional(InputMode),
  policy: Type.Optional(Type.String()),
  context: Type.Optional(ContextMode),
  timeoutMs: Type.Optional(Type.Number()),
  artifacts: Type.Optional(Type.Array(Type.String())),
  model: Type.Optional(Type.String()),
  cwd: Type.Optional(Type.String()),
};

export const PamRunParams = Type.Union([
  Type.Object({ ...RunCommon, execution: Type.Optional(Type.Literal("sync")) }),
  Type.Object({ ...RunCommon, execution: Type.Literal("background") }),
]);

const FlowCommon = {
  mode: FlowMode,
  spec: Type.String(),
  name: Type.Optional(Type.String()),
  policy: Type.Optional(Type.String()),
  timeoutMs: Type.Optional(Type.Number()),
};

export const PamFlowParams = Type.Union([
  Type.Object({ ...FlowCommon, action: Type.Literal("preview") }),
  Type.Object({ ...FlowCommon, action: Type.Literal("run"), input: Type.Optional(Type.Union([Type.String(), Type.Any()])), approval: Type.Optional(Type.Union([Type.Literal("required"), Type.Literal("allow-ephemeral")])), previewHash: Type.Optional(Type.String()) }),
  Type.Object({ ...FlowCommon, action: Type.Literal("draft") }),
]);

const ScratchpadSourceFields = {
  source: Type.Optional(Type.String({ description: "Explicit constrained TypeScript source: export default async function run(ctx) { ... }." })),
  sourcePath: Type.Optional(Type.String({ description: "Local TypeScript scratchpad path to read. Relative paths resolve from the PAM store cwd." })),
};

export const PamScratchpadParams = Type.Union([
  Type.Object({ action: Type.Literal("preview"), ...ScratchpadSourceFields, policy: Type.Optional(Type.String()), mode: Type.Optional(ScratchpadMode) }),
  Type.Object({ action: Type.Literal("run"), ...ScratchpadSourceFields, input: Type.Optional(Type.Union([Type.String(), Type.Any()])), name: Type.Optional(Type.String()), policy: Type.Optional(Type.String()), mode: Type.Optional(ScratchpadMode), timeoutMs: Type.Optional(Type.Number()), previewHash: Type.Optional(Type.String()) }),
  Type.Object({ action: Type.Literal("show"), programRunId: Type.String({ description: "Scratchpad ProgramRun id returned by pam_scratchpad run." }), maxBytes: Type.Optional(Type.Number()) }),
]);

export const PamRegistryParams = Type.Union([
  Type.Object({ action: Type.Literal("reload"), cwd: Type.Optional(Type.String()), globalRoot: Type.Optional(Type.String()), projectRoot: Type.Optional(Type.String()) }),
  Type.Object({ action: Type.Literal("route"), cwd: Type.Optional(Type.String()), projectRoot: Type.Optional(Type.String()), globalRoot: Type.Optional(Type.String()) }),
  Type.Object({ action: Type.Literal("list"), kind: Type.Optional(RegistryKind) }),
  Type.Object({ action: Type.Literal("show"), kind: Type.Optional(RegistryKind), id: Type.String() }),
  Type.Object({ action: Type.Literal("validate"), kind: Type.Optional(RegistryKind), sourcePath: Type.String() }),
  Type.Object({ action: Type.Literal("list-starter-packs") }),
  Type.Object({ action: Type.Literal("install-starter-pack"), packId: Type.Optional(Type.String()), id: Type.Optional(Type.String()), projectRoot: Type.Optional(Type.String()), cwd: Type.Optional(Type.String()), overwrite: Type.Optional(Type.Boolean()) }),
]);

export const PamJobsParams = Type.Union([
  Type.Object({ action: Type.Literal("list") }),
  Type.Object({ action: Type.Literal("show"), id: Type.String(), idKind: Type.Optional(IdKind), includeResult: Type.Optional(Type.Boolean()), maxResultBytes: Type.Optional(Type.Number()) }),
  Type.Object({ action: Type.Literal("await"), id: Type.String(), idKind: Type.Optional(IdKind), includeResult: Type.Optional(Type.Boolean()), maxResultBytes: Type.Optional(Type.Number()), timeoutMs: Type.Optional(Type.Number()), pollIntervalMs: Type.Optional(Type.Number()) }),
  Type.Object({ action: Type.Literal("logs"), id: Type.String(), idKind: Type.Optional(IdKind), maxResultBytes: Type.Optional(Type.Number()) }),
  Type.Object({ action: Type.Literal("cancel"), id: Type.String(), idKind: Type.Optional(IdKind), reason: Type.Optional(Type.String()), mode: Type.Optional(Type.Union([Type.Literal("soft"), Type.Literal("hard")])) }),
  Type.Object({ action: Type.Literal("reconcile"), id: Type.String(), idKind: Type.Optional(IdKind), includeResult: Type.Optional(Type.Boolean()), maxResultBytes: Type.Optional(Type.Number()) }),
]);

export const PamDoctorParams = Type.Object({
  scope: Type.Optional(Type.Union([Type.Literal("all"), Type.Literal("registry"), Type.Literal("agent"), Type.Literal("workflow"), Type.Literal("policy"), Type.Literal("storage"), Type.Literal("runtime"), Type.Literal("daemon"), Type.Literal("sessions"), Type.Literal("artifacts"), Type.Literal("audit"), Type.Literal("ui")])),
  id: Type.Optional(Type.String()),
  fix: Type.Optional(Type.Union([Type.Literal("none"), Type.Literal("safe")])),
  format: Type.Optional(Type.Union([Type.Literal("summary"), Type.Literal("detailed"), Type.Literal("json")]))
});

const ArtifactCommon = {
  cwd: Type.Optional(Type.String()),
  maxBytes: Type.Optional(Type.Number()),
};

export const PamArtifactsParams = Type.Union([
  Type.Object({ action: Type.Literal("read-ref"), ref: Type.Any(), ...ArtifactCommon }),
  Type.Object({ action: Type.Literal("read-ref"), refs: Type.Array(Type.Any()), ...ArtifactCommon }),
  Type.Object({ action: Type.Literal("validate-ref"), artifact: Type.Any(), cwd: Type.Optional(Type.String()) }),
  Type.Object({ action: Type.Literal("validate-ref"), ref: Type.Any(), cwd: Type.Optional(Type.String()) }),
  Type.Object({ action: Type.Literal("validate-ref"), refs: Type.Array(Type.Any()), cwd: Type.Optional(Type.String()) }),
  Type.Object({ action: Type.Literal("query-artifact"), artifact: Type.Any(), id: Type.String() }),
  Type.Object({ action: Type.Literal("audit"), sessionPath: Type.Optional(Type.String()), runId: Type.Optional(Type.String()), outDir: Type.Optional(Type.String()) }),
  Type.Object({ action: Type.Literal("schema-validate"), schemaPath: Type.Optional(Type.String()), artifactPath: Type.Optional(Type.String()), path: Type.Optional(Type.String()), definition: Type.Optional(Type.String()) }),
  Type.Object({ action: Type.Literal("session-search"), query: Type.String(), root: Type.Optional(Type.String()) }),
  Type.Object({ action: Type.Literal("session-excerpt"), path: Type.String(), aroundLine: Type.Number(), contextLines: Type.Optional(Type.Number()), maxBytes: Type.Optional(Type.Number()) }),
  Type.Object({ action: Type.Literal("run-evidence"), runId: Type.String(), maxBytes: Type.Optional(Type.Number()) }),
  Type.Object({ action: Type.Literal("run-evidence"), programRunId: Type.String(), maxBytes: Type.Optional(Type.Number()) }),
  Type.Object({ action: Type.Literal("run-evidence"), invocationId: Type.String(), maxBytes: Type.Optional(Type.Number()) }),
  Type.Object({ action: Type.Literal("run-evidence"), taskId: Type.String(), maxBytes: Type.Optional(Type.Number()) }),
  Type.Object({ action: Type.Literal("run-evidence"), backgroundId: Type.String(), maxBytes: Type.Optional(Type.Number()) }),
]);
