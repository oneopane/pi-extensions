export type AgentToolMode = "read" | "verify" | "write";

export interface LoopPolicy {
  maxActions?: number;
  maxIterations?: number;
  stopOnAgentFailure?: boolean;
  blockOnIncompleteWriteAction?: boolean;
}

export interface LoopSpec<TState = unknown, TResult = unknown> {
  key: string;
  initialState: TState;
  route(state: TState): LoopAction<TResult>;
  reduce(state: TState, event: LoopEvent): TState;
  policy?: LoopPolicy;
}

export interface AgentLoopAction {
  type: "agent";
  key: string;
  kind: string;
  mode: AgentToolMode;
  label?: string;
  prompt: string;
  schema?: unknown;
  version?: string;
}

export interface CompleteLoopAction<TResult = unknown> {
  type: "complete";
  result: TResult;
}

export interface BlockedLoopAction<TResult = unknown> {
  type: "blocked";
  reason: string;
  result?: TResult;
}

export interface FailedLoopAction<TResult = unknown> {
  type: "failed";
  reason: string;
  result?: TResult;
}

export type TerminalLoopAction<TResult = unknown> =
  | CompleteLoopAction<TResult>
  | BlockedLoopAction<TResult>
  | FailedLoopAction<TResult>;

export type LoopAction<TResult = unknown> = AgentLoopAction | TerminalLoopAction<TResult>;

export type LoopStatus = "running" | "complete" | "blocked" | "failed";
export type LoopActionRecordStatus = "started" | "completed" | "failed";

export interface LoopEvent {
  type: string;
  actionKey?: string;
  actionHash?: string;
  kind?: string;
  mode?: AgentToolMode;
  result?: unknown;
  error?: string;
  reason?: string;
  [key: string]: unknown;
}

export interface LoopEventRecord<TEvent extends LoopEvent = LoopEvent> {
  sequence: number;
  revision: number;
  createdAt: string;
  event: TEvent;
}

export interface LoopManifest {
  version: 1;
  loopKey: string;
  safeLoopKey: string;
  workflowName: string;
  stateVersion: string;
  stateSchemaHash: string;
  scriptHash: string;
  cwd: string;
  status: LoopStatus;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface LoopStateSnapshot<TState = unknown> {
  version: 1;
  revision: number;
  updatedAt: string;
  state: TState;
}

export interface LoopActionRecord {
  version: 1;
  key: string;
  safeActionKey: string;
  kind: string;
  mode: AgentToolMode;
  status: LoopActionRecordStatus;
  actionHash: string;
  action: AgentLoopAction;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  failedAt?: string;
  error?: string;
  resultRef?: string;
}

export interface LoopActionResultRecord<TResult = unknown> {
  version: 1;
  key: string;
  safeActionKey: string;
  actionHash: string;
  completedAt: string;
  result: TResult;
}

export interface LoopStorePaths {
  root: string;
  loopDir: string;
  manifest: string;
  events: string;
  state: string;
  actionsDir: string;
  resultsDir: string;
}
