export type PiSessionIndexStatus = "present" | "missing" | "unreadable" | "malformed";
export type PiSessionIndexScope = "global" | "project" | "custom";

export interface PiSessionLink {
  relation:
    | "parent"
    | "child"
    | "forked-from"
    | "handoff-from"
    | "owned-by"
    | "created-for"
    | string;
  target: string;
  metadata?: Record<string, unknown>;
}

export interface PiSessionIndexRecord {
  sessionFile: string;
  realSessionFile: string;
  sessionDir: string;

  sessionId?: string;
  cwd?: string;
  parentSession?: string;

  createdAt?: string;
  modifiedAt: string;
  sizeBytes: number;
  indexedAt: string;

  sessionName?: string;
  firstUserMessage?: string;
  entryCount?: number;

  namespace?: string;
  ownerKind?: string;
  ownerId?: string;
  purpose?: string;
  labels?: Record<string, string>;

  links?: PiSessionLink[];

  status: PiSessionIndexStatus;
  warnings: string[];
}

export interface PiSessionIndexAliases {
  bySessionId: Record<string, string[]>;
  byOwnerId: Record<string, string[]>;
  byNamespace: Record<string, string[]>;
  byCwd: Record<string, string[]>;
  byParentSession: Record<string, string[]>;
}

export interface PiSessionIndexState {
  schemaVersion: 1;
  recordsByRealPath: Record<string, PiSessionIndexRecord>;
  aliases: PiSessionIndexAliases;
  updatedAt: string;
  warnings: string[];
}

export interface PiSessionIndexStoreOptions {
  cwd?: string;
  indexDir?: string;
  scope?: PiSessionIndexScope;
}

export interface PiSessionRegisterInput extends IndexedPiSessionMetadata {
  sessionFile: string;
  /** Optional adapter-provided fallback when the JSONL header is not yet readable. */
  sessionId?: string;
  /** Optional adapter-provided fallback when the JSONL header is not yet readable. */
  cwd?: string;
  /** Optional adapter-provided fallback for newly forked sessions. */
  parentSession?: string;
  /** Optional adapter-provided creation timestamp fallback. */
  createdAt?: string;
}

export interface PiSessionAnnotateInput extends IndexedPiSessionMetadata {
  ref: PiSessionRef;
  replaceLabels?: boolean;
}

export interface PiSessionLinkInput {
  ref: PiSessionRef;
  link: PiSessionLink;
}

export type PiSessionRef =
  | string
  | {
      sessionFile?: string;
      realSessionFile?: string;
      sessionId?: string;
      cwd?: string;
      namespace?: string;
      ownerKind?: string;
      ownerId?: string;
      purpose?: string;
      labels?: Record<string, string>;
      parentSession?: string;
    };

export interface PiSessionQuery {
  sessionFile?: string;
  realSessionFile?: string;
  sessionId?: string;
  cwd?: string;
  namespace?: string;
  ownerKind?: string;
  ownerId?: string;
  purpose?: string;
  labels?: Record<string, string>;
  parentSession?: string;
  status?: PiSessionIndexStatus | PiSessionIndexStatus[];
  modifiedSince?: string | Date;
  modifiedUntil?: string | Date;
  limit?: number;
  sort?: "modified-desc" | "modified-asc" | "created-desc" | "created-asc";
}

export interface PiSessionRootSpec {
  root: string;
  label?: string;
  allowMissing?: boolean;
}

export interface PiSessionResolvedRoot extends PiSessionRootSpec {
  root: string;
  realRoot?: string;
  source: "default" | "project" | "custom";
  exists: boolean;
  warnings: string[];
}

export interface PiSessionScanOptions {
  roots?: PiSessionRootSpec[];
  cwd?: string;
  includeDefaultPiRoot?: boolean;
  includeProjectRoots?: boolean;
  allowedRoots?: string[];
  maxFiles?: number;
  maxDirs?: number;
  maxDepth?: number;
  maxBytesPerFile?: number;
  followSymlinks?: boolean;
}

export interface PiSessionScanResult {
  roots: PiSessionResolvedRoot[];
  records: PiSessionIndexRecord[];
  scanned: {
    files: number;
    dirs: number;
    maxFiles: number;
    maxDirs: number;
    maxDepth: number;
    maxBytesPerFile: number;
  };
  warnings: string[];
}

export interface PiSessionRebuildOptions extends PiSessionScanOptions, PiSessionIndexStoreOptions {
  preserveAnnotations?: boolean;
  markMissing?: boolean;
}

export interface PiSessionParseOptions {
  maxBytes?: number;
  maxLines?: number;
}

export interface PiSessionHeaderMetadata {
  type: "session";
  version?: number;
  id: string;
  timestamp: string;
  cwd: string;
  parentSession?: string;
}

export interface PiSessionParsedMetadata {
  path: string;
  header?: PiSessionHeaderMetadata;
  sessionName?: string;
  firstUserMessage?: string;
  entryCount: number;
  bytesRead: number;
  truncated: boolean;
  status: Exclude<PiSessionIndexStatus, "missing">;
  warnings: string[];
}

export interface IndexedPiSessionMetadata {
  namespace?: string;
  ownerKind?: string;
  ownerId?: string;
  purpose?: string;
  labels?: Record<string, string>;
  links?: PiSessionLink[];
}

export interface PiSessionIndexStore {
  readonly indexDir: string;
  readonly indexPath: string;
  readonly eventsPath: string;

  load(): Promise<PiSessionIndexState>;
  save(state: PiSessionIndexState): Promise<void>;

  register(record: PiSessionRegisterInput): Promise<PiSessionIndexRecord>;
  annotate(input: PiSessionAnnotateInput): Promise<PiSessionIndexRecord>;
  link(input: PiSessionLinkInput): Promise<PiSessionIndexRecord>;

  query(query: PiSessionQuery): Promise<PiSessionIndexRecord[]>;
  resolve(ref: PiSessionRef): Promise<PiSessionIndexRecord | undefined>;

  rebuild(options?: PiSessionRebuildOptions): Promise<PiSessionIndexState>;
}

export interface PiSessionIndexEvent<TPayload = unknown> {
  id: string;
  type:
    | "pi_session.registered"
    | "pi_session.annotated"
    | "pi_session.linked"
    | "pi_session.missing"
    | "pi_session.reindexed";
  timestamp: string;
  payload: TPayload;
}
