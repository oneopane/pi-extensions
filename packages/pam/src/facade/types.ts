export type PamRunParams = {
  target: string;
  input?: string | Record<string, unknown> | unknown;
  inputMode?: "auto" | "text" | "json";
  execution?: "sync" | "background";
  policy?: string;
  context?: "fresh" | "fork";
  timeoutMs?: number;
  artifacts?: string[];
  model?: string;
  cwd?: string;
};

export type PamFlowParams = {
  mode: "natural" | "typescript";
  action: "preview" | "run" | "draft";
  spec: string;
  input?: string | Record<string, unknown> | unknown;
  name?: string;
  policy?: string;
  timeoutMs?: number;
  approval?: "required" | "allow-ephemeral";
  previewHash?: string;
};

export type PamScratchpadMode = "read" | "verify" | "write";

export type PamScratchpadParams =
  | {
    action: "preview";
    source?: string;
    sourcePath?: string;
    policy?: string;
    mode?: PamScratchpadMode;
  }
  | {
    action: "run";
    source?: string;
    sourcePath?: string;
    input?: string | Record<string, unknown> | unknown;
    name?: string;
    policy?: string;
    mode?: PamScratchpadMode;
    timeoutMs?: number;
    previewHash?: string;
  }
  | {
    action: "show";
    programRunId: string;
    maxBytes?: number;
  };

export type PamJobsParams = {
  action: "list" | "show" | "await" | "logs" | "cancel" | "reconcile";
  id?: string;
  idKind?: "auto" | "backgroundId" | "invocationId" | "runId" | "taskId";
  reason?: string;
  mode?: "soft" | "hard";
  timeoutMs?: number;
  pollIntervalMs?: number;
  includeResult?: boolean;
  maxResultBytes?: number;
};

export type PamDoctorParams = {
  scope?: "all" | "registry" | "agent" | "workflow" | "policy" | "storage" | "runtime" | "daemon" | "sessions" | "artifacts" | "audit" | "ui";
  id?: string;
  fix?: "none" | "safe";
  format?: "summary" | "detailed" | "json";
};

export type PamArtifactsParams = {
  action: "read-ref" | "validate-ref" | "query-artifact" | "audit" | "schema-validate" | "session-search" | "session-excerpt" | "run-evidence";
  ref?: unknown;
  refs?: unknown[];
  artifact?: unknown;
  id?: string;
  path?: string;
  artifactId?: string;
  artifactType?: string;
  mimeType?: string;
  maxBytes?: number;
  verifySha256?: string;
  sessionPath?: string;
  runId?: string;
  programRunId?: string;
  outDir?: string;
  schemaPath?: string;
  artifactPath?: string;
  definition?: string;
  query?: string;
  root?: string;
  aroundLine?: number;
  contextLines?: number;
  cwd?: string;
  invocationId?: string;
  taskId?: string;
  backgroundId?: string;
};

export type PamFacadeToolResult<TDetails = unknown> = {
  content: Array<{ type: "text"; text: string }>;
  details: TDetails;
};
