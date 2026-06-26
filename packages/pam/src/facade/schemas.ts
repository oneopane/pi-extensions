import { Type } from "typebox";

const IdKind = Type.Union([Type.Literal("auto"), Type.Literal("backgroundId"), Type.Literal("invocationId"), Type.Literal("runId"), Type.Literal("taskId")]);
const ExecutionMode = Type.Union([Type.Literal("sync"), Type.Literal("background")]);
const InputMode = Type.Union([Type.Literal("auto"), Type.Literal("text"), Type.Literal("json")]);
const ContextMode = Type.Union([Type.Literal("fresh"), Type.Literal("fork")]);

export const PamRunParams = Type.Object({
  target: Type.String({ description: "Typed/composite/durable PAM target to run." }),
  input: Type.Optional(Type.Union([Type.String(), Type.Any()])),
  inputMode: Type.Optional(InputMode),
  execution: Type.Optional(ExecutionMode),
  policy: Type.Optional(Type.String()),
  context: Type.Optional(ContextMode),
  timeoutMs: Type.Optional(Type.Number()),
  artifacts: Type.Optional(Type.Array(Type.String())),
  model: Type.Optional(Type.String()),
  cwd: Type.Optional(Type.String()),
});

export const PamFlowParams = Type.Object({
  mode: Type.Union([Type.Literal("natural"), Type.Literal("typescript")]),
  action: Type.Union([Type.Literal("preview"), Type.Literal("run"), Type.Literal("draft")]),
  spec: Type.String(),
  input: Type.Optional(Type.Union([Type.String(), Type.Any()])),
  name: Type.Optional(Type.String()),
  policy: Type.Optional(Type.String()),
  timeoutMs: Type.Optional(Type.Number()),
  approval: Type.Optional(Type.Union([Type.Literal("required"), Type.Literal("allow-ephemeral")])),
  previewHash: Type.Optional(Type.String())
});

export const PamScratchpadParams = Type.Object({
  action: Type.Union([Type.Literal("preview"), Type.Literal("run")]),
  source: Type.String({ description: "Explicit constrained TypeScript source: export default async function run(ctx) { ... }." }),
  input: Type.Optional(Type.Union([Type.String(), Type.Any()])),
  name: Type.Optional(Type.String()),
  policy: Type.Optional(Type.String()),
  timeoutMs: Type.Optional(Type.Number()),
  previewHash: Type.Optional(Type.String())
});

export const PamRegistryParams = Type.Object({
  action: Type.Union([Type.Literal("reload"), Type.Literal("route"), Type.Literal("list"), Type.Literal("show"), Type.Literal("validate"), Type.Literal("list-starter-packs"), Type.Literal("install-starter-pack")]),
  kind: Type.Optional(Type.Union([Type.Literal("agent"), Type.Literal("composite"), Type.Literal("prompt"), Type.Literal("policy"), Type.Literal("workflow"), Type.Literal("starter-pack")])),
  id: Type.Optional(Type.String()),
  sourcePath: Type.Optional(Type.String()),
  cwd: Type.Optional(Type.String()),
  projectRoot: Type.Optional(Type.String()),
  globalRoot: Type.Optional(Type.String()),
  packId: Type.Optional(Type.String()),
  overwrite: Type.Optional(Type.Boolean())
});

export const PamJobsParams = Type.Object({
  action: Type.Union([Type.Literal("list"), Type.Literal("show"), Type.Literal("await"), Type.Literal("logs"), Type.Literal("cancel"), Type.Literal("reconcile")]),
  id: Type.Optional(Type.String()),
  idKind: Type.Optional(IdKind),
  reason: Type.Optional(Type.String()),
  mode: Type.Optional(Type.Union([Type.Literal("soft"), Type.Literal("hard")])),
  timeoutMs: Type.Optional(Type.Number()),
  pollIntervalMs: Type.Optional(Type.Number()),
  includeResult: Type.Optional(Type.Boolean()),
  maxResultBytes: Type.Optional(Type.Number())
});

export const PamDoctorParams = Type.Object({
  scope: Type.Optional(Type.Union([Type.Literal("all"), Type.Literal("registry"), Type.Literal("agent"), Type.Literal("workflow"), Type.Literal("policy"), Type.Literal("storage"), Type.Literal("runtime"), Type.Literal("daemon"), Type.Literal("sessions"), Type.Literal("artifacts"), Type.Literal("audit"), Type.Literal("ui")])),
  id: Type.Optional(Type.String()),
  fix: Type.Optional(Type.Union([Type.Literal("none"), Type.Literal("safe")])),
  format: Type.Optional(Type.Union([Type.Literal("summary"), Type.Literal("detailed"), Type.Literal("json")]))
});

export const PamArtifactsParams = Type.Object({
  action: Type.Union([Type.Literal("read-ref"), Type.Literal("validate-ref"), Type.Literal("query-artifact"), Type.Literal("audit"), Type.Literal("schema-validate"), Type.Literal("session-search"), Type.Literal("session-excerpt"), Type.Literal("run-evidence")]),
  ref: Type.Optional(Type.Any()),
  refs: Type.Optional(Type.Array(Type.Any())),
  artifact: Type.Optional(Type.Any()),
  id: Type.Optional(Type.String()),
  path: Type.Optional(Type.String()),
  artifactId: Type.Optional(Type.String()),
  artifactType: Type.Optional(Type.String()),
  mimeType: Type.Optional(Type.String()),
  maxBytes: Type.Optional(Type.Number()),
  verifySha256: Type.Optional(Type.String()),
  sessionPath: Type.Optional(Type.String()),
  runId: Type.Optional(Type.String()),
  outDir: Type.Optional(Type.String()),
  schemaPath: Type.Optional(Type.String()),
  artifactPath: Type.Optional(Type.String()),
  definition: Type.Optional(Type.String()),
  query: Type.Optional(Type.String()),
  root: Type.Optional(Type.String()),
  aroundLine: Type.Optional(Type.Number()),
  contextLines: Type.Optional(Type.Number()),
  cwd: Type.Optional(Type.String()),
  invocationId: Type.Optional(Type.String()),
  taskId: Type.Optional(Type.String()),
  backgroundId: Type.Optional(Type.String())
});
