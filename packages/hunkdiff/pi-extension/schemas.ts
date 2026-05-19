import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { Type, StringEnum } from "@earendil-works/pi-ai";

const strict = { additionalProperties: false } as const;
const positiveInteger = { minimum: 1 } as const;

export const SelectorSchema = Type.Object(
  {
    sessionId: Type.Optional(Type.String({ description: "Live Hunk session id." })),
    repo: Type.Optional(Type.String({ description: "Repository root used to select a live session." })),
  },
  strict,
);

export const ListSchema = Type.Object({}, strict);
export const GetSchema = SelectorSchema;
export const ContextSchema = SelectorSchema;

export const ReviewSchema = Type.Object(
  {
    ...SelectorSchema.properties,
    includePatch: Type.Optional(
      Type.Boolean({ description: "Include raw unified patches in details.result." }),
    ),
    includeNotes: Type.Optional(Type.Boolean({ description: "Include live review notes." })),
  },
  strict,
);

export const NavigateSchema = Type.Object(
  {
    ...SelectorSchema.properties,
    filePath: Type.Optional(Type.String({ description: "Diff file path as shown by Hunk." })),
    hunk: Type.Optional(Type.Integer({ ...positiveInteger, description: "1-based hunk number." })),
    oldLine: Type.Optional(
      Type.Integer({ ...positiveInteger, description: "1-based old-side line number." }),
    ),
    newLine: Type.Optional(
      Type.Integer({ ...positiveInteger, description: "1-based new-side line number." }),
    ),
    commentDirection: Type.Optional(
      StringEnum(["next", "prev"] as const, {
        description: "Jump to the next or previous annotated hunk.",
      }),
    ),
  },
  strict,
);

export const ReloadSchema = Type.Object(
  {
    sessionId: Type.Optional(Type.String({ description: "Live Hunk session id." })),
    repo: Type.Optional(Type.String({ description: "Repository root selecting the live session." })),
    sessionPath: Type.Optional(
      Type.String({ description: "Advanced selector for the live window's current path." }),
    ),
    source: Type.Optional(
      Type.String({ description: "Directory where the replacement diff/show command should run." }),
    ),
    command: StringEnum(["diff", "show"] as const, {
      description: "Replacement Hunk review command.",
    }),
    target: Type.Optional(Type.String({ description: "Diff range or show ref." })),
    pathspecs: Type.Optional(
      Type.Array(Type.String(), { description: "Pathspecs passed after `--` to diff/show." }),
    ),
    staged: Type.Optional(Type.Boolean({ description: "For diff: show staged changes." })),
    excludeUntracked: Type.Optional(
      Type.Boolean({ description: "For diff: exclude untracked working-tree files." }),
    ),
  },
  strict,
);

export const CommentAddSchema = Type.Object(
  {
    ...SelectorSchema.properties,
    filePath: Type.String({ description: "Diff file path as shown by Hunk." }),
    oldLine: Type.Optional(
      Type.Integer({ ...positiveInteger, description: "1-based old-side line number." }),
    ),
    newLine: Type.Optional(
      Type.Integer({ ...positiveInteger, description: "1-based new-side line number." }),
    ),
    summary: Type.String({ description: "Short inline review note." }),
    rationale: Type.Optional(Type.String({ description: "Optional longer explanation." })),
    author: Type.Optional(Type.String({ description: "Optional author label." })),
    focus: Type.Optional(Type.Boolean({ description: "Focus the live viewport on the new note." })),
  },
  strict,
);

export const CommentApplyItemSchema = Type.Object(
  {
    filePath: Type.String({ description: "Diff file path as shown by Hunk." }),
    hunk: Type.Optional(Type.Integer({ ...positiveInteger, description: "1-based hunk number." })),
    hunkNumber: Type.Optional(
      Type.Integer({ ...positiveInteger, description: "1-based hunk number alias." }),
    ),
    oldLine: Type.Optional(
      Type.Integer({ ...positiveInteger, description: "1-based old-side line number." }),
    ),
    newLine: Type.Optional(
      Type.Integer({ ...positiveInteger, description: "1-based new-side line number." }),
    ),
    summary: Type.String({ description: "Short inline review note." }),
    rationale: Type.Optional(Type.String({ description: "Optional longer explanation." })),
    author: Type.Optional(Type.String({ description: "Optional author label." })),
  },
  strict,
);

export const CommentApplySchema = Type.Object(
  {
    ...SelectorSchema.properties,
    comments: Type.Array(CommentApplyItemSchema, {
      minItems: 1,
      description: "Batch of comments to apply in one CLI call.",
    }),
    focus: Type.Optional(Type.Boolean({ description: "Focus the first applied note." })),
  },
  strict,
);

export const CommentListSchema = Type.Object(
  {
    ...SelectorSchema.properties,
    filePath: Type.Optional(Type.String({ description: "Filter comments to one diff file." })),
    type: Type.Optional(
      StringEnum(["live", "all", "ai", "agent", "user"] as const, {
        description: "Filter comment/note type.",
      }),
    ),
  },
  strict,
);

export const CommentRemoveSchema = Type.Object(
  {
    ...SelectorSchema.properties,
    commentId: Type.String({ description: "Live comment id to remove." }),
  },
  strict,
);

export const CommentClearSchema = Type.Object(
  {
    ...SelectorSchema.properties,
    filePath: Type.Optional(Type.String({ description: "Clear only comments for one diff file." })),
    confirm: Type.Boolean({ description: "Must be true to clear live comments." }),
  },
  strict,
);

export interface SelectorInput {
  sessionId?: string;
  repo?: string;
}

export interface NavigateInput extends SelectorInput {
  filePath?: string;
  hunk?: number;
  oldLine?: number;
  newLine?: number;
  commentDirection?: "next" | "prev";
}

export interface ReloadInput {
  sessionId?: string;
  repo?: string;
  sessionPath?: string;
  source?: string;
  command: "diff" | "show";
  target?: string;
  pathspecs?: string[];
  staged?: boolean;
  excludeUntracked?: boolean;
}

export interface CommentAddInput extends SelectorInput {
  filePath: string;
  oldLine?: number;
  newLine?: number;
  summary: string;
  rationale?: string;
  author?: string;
  focus?: boolean;
}

export interface CommentApplyItemInput {
  filePath: string;
  hunk?: number;
  hunkNumber?: number;
  oldLine?: number;
  newLine?: number;
  summary: string;
  rationale?: string;
  author?: string;
}

export interface CommentApplyInput extends SelectorInput {
  comments: CommentApplyItemInput[];
  focus?: boolean;
}

export interface CommentListInput extends SelectorInput {
  filePath?: string;
  type?: "live" | "all" | "ai" | "agent" | "user";
}

export interface CommentRemoveInput extends SelectorInput {
  commentId: string;
}

export interface CommentClearInput extends SelectorInput {
  filePath?: string;
  confirm: boolean;
}

function countDefined(values: unknown[]) {
  return values.filter((value) => value !== undefined).length;
}

function normalizeLocalPath(value: string, cwd?: string) {
  const resolved = resolve(cwd ?? process.cwd(), value);
  try {
    return realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

function pushSelectorArgs(args: string[], input: SelectorInput, cwd?: string) {
  if (input.sessionId && input.repo) {
    throw new Error("Specify either sessionId or repo, not both.");
  }

  if (input.sessionId) {
    args.push(input.sessionId);
  }

  if (input.repo) {
    args.push("--repo", normalizeLocalPath(input.repo, cwd));
  }
}

function pushJson(args: string[]) {
  args.push("--json");
  return args;
}

/** Build argv for `hunk session list --json`. */
export function buildListArgs() {
  return pushJson(["session", "list"]);
}

/** Build argv for `hunk session get ... --json`. */
export function buildGetArgs(input: SelectorInput, cwd?: string) {
  const args = ["session", "get"];
  pushSelectorArgs(args, input, cwd);
  return pushJson(args);
}

/** Build argv for `hunk session context ... --json`. */
export function buildContextArgs(input: SelectorInput, cwd?: string) {
  const args = ["session", "context"];
  pushSelectorArgs(args, input, cwd);
  return pushJson(args);
}

/** Build argv for `hunk session review ... --json`. */
export function buildReviewArgs(
  input: SelectorInput & { includePatch?: boolean; includeNotes?: boolean },
  cwd?: string,
) {
  const args = ["session", "review"];
  pushSelectorArgs(args, input, cwd);
  if (input.includePatch) args.push("--include-patch");
  if (input.includeNotes) args.push("--include-notes");
  return pushJson(args);
}

/** Build argv for `hunk session navigate ... --json`, validating target mode first. */
export function buildNavigateArgs(input: NavigateInput, cwd?: string) {
  const targetCount = countDefined([
    input.hunk,
    input.oldLine,
    input.newLine,
    input.commentDirection,
  ]);
  if (targetCount !== 1) {
    throw new Error(
      "navigate must specify exactly one of hunk, oldLine, newLine, or commentDirection.",
    );
  }

  const args = ["session", "navigate"];
  pushSelectorArgs(args, input, cwd);

  if (input.commentDirection) {
    if (input.filePath) {
      throw new Error("comment navigation must not include filePath.");
    }
    args.push(input.commentDirection === "next" ? "--next-comment" : "--prev-comment");
    return pushJson(args);
  }

  if (!input.filePath) {
    throw new Error("navigate requires filePath when targeting hunk, oldLine, or newLine.");
  }

  args.push("--file", input.filePath);
  if (input.hunk !== undefined) args.push("--hunk", String(input.hunk));
  if (input.oldLine !== undefined) args.push("--old-line", String(input.oldLine));
  if (input.newLine !== undefined) args.push("--new-line", String(input.newLine));
  return pushJson(args);
}

/** Build argv for `hunk session reload ... --json -- diff|show ...`. */
export function buildReloadArgs(input: ReloadInput, cwd?: string) {
  const selectorCount = countDefined([input.sessionId, input.repo, input.sessionPath]);
  if (selectorCount > 1) {
    throw new Error("reload must specify only one of sessionId, repo, or sessionPath.");
  }
  if (input.command === "show" && input.staged) {
    throw new Error("reload staged is only valid with command: diff.");
  }
  if (input.command === "show" && input.excludeUntracked) {
    throw new Error("reload excludeUntracked is only valid with command: diff.");
  }

  const args = ["session", "reload"];
  if (input.sessionId) args.push(input.sessionId);
  if (input.repo) args.push("--repo", normalizeLocalPath(input.repo, cwd));
  if (input.sessionPath) args.push("--session-path", normalizeLocalPath(input.sessionPath, cwd));
  if (input.source) args.push("--source", normalizeLocalPath(input.source, cwd));
  args.push("--json", "--", input.command);
  if (input.staged) args.push("--staged");
  if (input.excludeUntracked) args.push("--exclude-untracked");
  if (input.target) args.push(input.target);
  if (input.pathspecs && input.pathspecs.length > 0) args.push("--", ...input.pathspecs);
  return args;
}

/** Build argv for `hunk session comment add ... --json`. */
export function buildCommentAddArgs(input: CommentAddInput, cwd?: string) {
  if (countDefined([input.oldLine, input.newLine]) !== 1) {
    throw new Error("comment add must specify exactly one of oldLine or newLine.");
  }

  const args = ["session", "comment", "add"];
  pushSelectorArgs(args, input, cwd);
  args.push("--file", input.filePath, "--summary", input.summary);
  if (input.oldLine !== undefined) args.push("--old-line", String(input.oldLine));
  if (input.newLine !== undefined) args.push("--new-line", String(input.newLine));
  if (input.rationale) args.push("--rationale", input.rationale);
  if (input.author) args.push("--author", input.author);
  if (input.focus) args.push("--focus");
  return pushJson(args);
}

function normalizeApplyComment(item: CommentApplyItemInput) {
  if (countDefined([item.hunk, item.hunkNumber, item.oldLine, item.newLine]) !== 1) {
    throw new Error(
      `comment apply item for ${item.filePath} must specify exactly one of hunk, hunkNumber, oldLine, or newLine.`,
    );
  }

  return {
    filePath: item.filePath,
    ...(item.hunk !== undefined ? { hunk: item.hunk } : {}),
    ...(item.hunkNumber !== undefined ? { hunkNumber: item.hunkNumber } : {}),
    ...(item.oldLine !== undefined ? { oldLine: item.oldLine } : {}),
    ...(item.newLine !== undefined ? { newLine: item.newLine } : {}),
    summary: item.summary,
    ...(item.rationale ? { rationale: item.rationale } : {}),
    ...(item.author ? { author: item.author } : {}),
  };
}

/** Build argv/stdin for `hunk session comment apply ... --stdin --json`. */
export function buildCommentApplyCommand(input: CommentApplyInput, cwd?: string) {
  if (input.comments.length === 0) {
    throw new Error("comment apply requires at least one comment.");
  }

  const args = ["session", "comment", "apply"];
  pushSelectorArgs(args, input, cwd);
  args.push("--stdin");
  if (input.focus) args.push("--focus");
  pushJson(args);

  return {
    args,
    stdin: `${JSON.stringify({ comments: input.comments.map(normalizeApplyComment) })}\n`,
  };
}

/** Build argv for `hunk session comment list ... --json`. */
export function buildCommentListArgs(input: CommentListInput, cwd?: string) {
  const args = ["session", "comment", "list"];
  pushSelectorArgs(args, input, cwd);
  if (input.filePath) args.push("--file", input.filePath);
  if (input.type) args.push("--type", input.type);
  return pushJson(args);
}

/** Build argv for `hunk session comment rm ... --json`. */
export function buildCommentRemoveArgs(input: CommentRemoveInput, cwd?: string) {
  const args = ["session", "comment", "rm"];
  pushSelectorArgs(args, input, cwd);
  args.push(input.commentId);
  return pushJson(args);
}

/** Build argv for `hunk session comment clear ... --yes --json`. */
export function buildCommentClearArgs(input: CommentClearInput, cwd?: string) {
  if (input.confirm !== true) {
    throw new Error("comment clear requires confirm: true.");
  }

  const args = ["session", "comment", "clear"];
  pushSelectorArgs(args, input, cwd);
  if (input.filePath) args.push("--file", input.filePath);
  args.push("--yes");
  return pushJson(args);
}
