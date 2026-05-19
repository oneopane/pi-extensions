import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { runHunkJson } from "./cli";
import {
  formatCommentAdd,
  formatCommentApply,
  formatCommentClear,
  formatCommentList,
  formatCommentRemove,
  formatNavigate,
  formatReload,
  formatSessionContext,
  formatSessionGet,
  formatSessionList,
  formatSessionReview,
  textContent,
} from "./format";
import {
  buildCommentAddArgs,
  buildCommentApplyCommand,
  buildCommentClearArgs,
  buildCommentListArgs,
  buildCommentRemoveArgs,
  buildContextArgs,
  buildGetArgs,
  buildListArgs,
  buildNavigateArgs,
  buildReloadArgs,
  buildReviewArgs,
  CommentAddSchema,
  CommentApplySchema,
  CommentClearSchema,
  CommentListSchema,
  CommentRemoveSchema,
  ContextSchema,
  GetSchema,
  ListSchema,
  NavigateSchema,
  ReloadSchema,
  ReviewSchema,
  type CommentAddInput,
  type CommentApplyInput,
  type CommentClearInput,
  type CommentListInput,
  type CommentRemoveInput,
  type NavigateInput,
  type ReloadInput,
  type SelectorInput,
} from "./schemas";

function detailsFor(args: string[], result: unknown) {
  return {
    command: ["hunk", ...args],
    result,
  };
}

async function executeJsonTool(
  args: string[],
  signal: AbortSignal | undefined,
  cwd: string | undefined,
  format: (result: any) => string,
  stdin?: string,
) {
  const result = await runHunkJson(args, signal, { cwd, stdin });
  return {
    content: textContent(format(result)),
    details: detailsFor(args, result),
  };
}

const selectorGuideline =
  "Use repo for normal worktree targeting, sessionId when multiple Hunk windows match, and never launch interactive hunk diff/show from Pi.";

export default function hunkPiExtension(pi: ExtensionAPI) {
  pi.registerTool({
    name: "hunk_session_list",
    label: "Hunk Sessions",
    description: "List live Hunk review sessions registered with the local Hunk daemon.",
    promptSnippet: "List live Hunk review windows via `hunk session list --json`.",
    promptGuidelines: [
      "Use hunk_session_list before steering Hunk when the active session is unknown.",
      selectorGuideline,
    ],
    parameters: ListSchema,
    async execute(_toolCallId, _params, signal, _onUpdate, ctx) {
      return executeJsonTool(buildListArgs(), signal, ctx.cwd, formatSessionList);
    },
  });

  pi.registerTool({
    name: "hunk_session_get",
    label: "Hunk Session",
    description: "Get metadata for one live Hunk session by session id or repo root.",
    promptSnippet: "Inspect one live Hunk review session's metadata and file list.",
    promptGuidelines: [
      "Use hunk_session_get to confirm repo/path/source before navigating or reloading a Hunk session.",
      selectorGuideline,
    ],
    parameters: GetSchema,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const args = buildGetArgs(params as SelectorInput, ctx.cwd);
      return executeJsonTool(args, signal, ctx.cwd, formatSessionGet);
    },
  });

  pi.registerTool({
    name: "hunk_session_context",
    label: "Hunk Focus",
    description: "Get the currently selected file and hunk for one live Hunk session.",
    promptSnippet: "Read the current live Hunk focus (selected file/hunk).",
    promptGuidelines: [
      "Use hunk_session_context before narrating what the user is currently seeing in Hunk.",
      selectorGuideline,
    ],
    parameters: ContextSchema,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const args = buildContextArgs(params as SelectorInput, ctx.cwd);
      return executeJsonTool(args, signal, ctx.cwd, formatSessionContext);
    },
  });

  pi.registerTool({
    name: "hunk_session_review",
    label: "Hunk Review Model",
    description:
      "Export the live Hunk review model. By default this returns file/hunk structure without raw patches; set includePatch only when necessary.",
    promptSnippet: "Inspect the live review's files and hunks via `hunk session review --json`.",
    promptGuidelines: [
      "Use hunk_session_review as the primary way to inspect Hunk diffs from Pi.",
      "Use hunk_session_review includePatch sparingly because raw patches can be large.",
      selectorGuideline,
    ],
    parameters: ReviewSchema,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const input = params as SelectorInput & { includePatch?: boolean; includeNotes?: boolean };
      const args = buildReviewArgs(input, ctx.cwd);
      return executeJsonTool(args, signal, ctx.cwd, (result) => formatSessionReview(result, input));
    },
  });

  pi.registerTool({
    name: "hunk_session_navigate",
    label: "Hunk Navigate",
    description:
      "Move a live Hunk window to one file/hunk/line target, or jump to the next/previous commented hunk.",
    promptSnippet: "Navigate a live Hunk window to a file hunk or comment target.",
    promptGuidelines: [
      "Use hunk_session_navigate to line up the user's Hunk window before explaining or commenting on code.",
      "Use hunk_session_navigate with exactly one target: hunk, oldLine, newLine, or commentDirection.",
      selectorGuideline,
    ],
    parameters: NavigateSchema,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const args = buildNavigateArgs(params as NavigateInput, ctx.cwd);
      return executeJsonTool(args, signal, ctx.cwd, formatNavigate);
    },
  });

  pi.registerTool({
    name: "hunk_session_reload",
    label: "Hunk Reload",
    description:
      "Replace the contents of an existing live Hunk window with a diff or show review command.",
    promptSnippet: "Reload a live Hunk window with a new `diff` or `show` review.",
    promptGuidelines: [
      "Use hunk_session_reload instead of launching interactive hunk diff/show directly from Pi.",
      "Use hunk_session_reload repo for normal worktrees; use sessionPath/source only for advanced split-path reloads.",
      selectorGuideline,
    ],
    parameters: ReloadSchema,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const args = buildReloadArgs(params as ReloadInput, ctx.cwd);
      return executeJsonTool(args, signal, ctx.cwd, formatReload);
    },
  });

  pi.registerTool({
    name: "hunk_session_comment_add",
    label: "Hunk Add Comment",
    description: "Add one live inline review comment to a Hunk session.",
    promptSnippet: "Add one inline Hunk review comment at an old or new line.",
    promptGuidelines: [
      "Use hunk_session_comment_add for one-off Hunk review notes after navigating to relevant code.",
      "Use hunk_session_comment_add with exactly one of oldLine or newLine.",
      selectorGuideline,
    ],
    parameters: CommentAddSchema,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const args = buildCommentAddArgs(params as CommentAddInput, ctx.cwd);
      return executeJsonTool(args, signal, ctx.cwd, formatCommentAdd);
    },
  });

  pi.registerTool({
    name: "hunk_session_comment_apply",
    label: "Hunk Apply Comments",
    description: "Apply a batch of live inline review comments to a Hunk session in one CLI call.",
    promptSnippet: "Apply multiple inline Hunk review comments in one batch.",
    promptGuidelines: [
      "Use hunk_session_comment_apply instead of many hunk_session_comment_add calls when several notes are ready.",
      "Use hunk_session_comment_apply items with exactly one target: hunk, hunkNumber, oldLine, or newLine.",
      selectorGuideline,
    ],
    parameters: CommentApplySchema,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const command = buildCommentApplyCommand(params as CommentApplyInput, ctx.cwd);
      return executeJsonTool(command.args, signal, ctx.cwd, formatCommentApply, command.stdin);
    },
  });

  pi.registerTool({
    name: "hunk_session_comment_list",
    label: "Hunk Comments",
    description: "List live inline comments or review notes for one Hunk session.",
    promptSnippet: "List live Hunk comments, optionally filtered by file or type.",
    promptGuidelines: [
      "Use hunk_session_comment_list to inspect existing Hunk notes before modifying or clearing them.",
      selectorGuideline,
    ],
    parameters: CommentListSchema,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const args = buildCommentListArgs(params as CommentListInput, ctx.cwd);
      return executeJsonTool(args, signal, ctx.cwd, formatCommentList);
    },
  });

  pi.registerTool({
    name: "hunk_session_comment_remove",
    label: "Hunk Remove Comment",
    description: "Remove one live inline comment from a Hunk session by comment id.",
    promptSnippet: "Remove one Hunk live comment by id.",
    promptGuidelines: [
      "Use hunk_session_comment_remove only after identifying the exact comment id with hunk_session_comment_list.",
      selectorGuideline,
    ],
    parameters: CommentRemoveSchema,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const args = buildCommentRemoveArgs(params as CommentRemoveInput, ctx.cwd);
      return executeJsonTool(args, signal, ctx.cwd, formatCommentRemove);
    },
  });

  pi.registerTool({
    name: "hunk_session_comment_clear",
    label: "Hunk Clear Comments",
    description: "Clear live inline comments from a Hunk session, optionally scoped to one file.",
    promptSnippet: "Clear Hunk live comments after explicit confirmation.",
    promptGuidelines: [
      "Use hunk_session_comment_clear only when the user asks to delete Hunk comments, and pass confirm true.",
      selectorGuideline,
    ],
    parameters: CommentClearSchema,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const args = buildCommentClearArgs(params as CommentClearInput, ctx.cwd);
      return executeJsonTool(args, signal, ctx.cwd, formatCommentClear);
    },
  });
}
