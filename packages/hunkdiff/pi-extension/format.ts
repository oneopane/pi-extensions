const MAX_CONTENT_CHARS = 8_000;

function truncateContent(text: string) {
  if (text.length <= MAX_CONTENT_CHARS) {
    return text;
  }

  return `${text.slice(0, MAX_CONTENT_CHARS)}\n… [summary truncated]`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function remainVerb(count: number) {
  return count === 1 ? "remains" : "remain";
}

function hunkCount(files: Array<{ hunkCount?: number; hunks?: unknown[] }>) {
  return files.reduce((total, file) => total + (file.hunkCount ?? file.hunks?.length ?? 0), 0);
}

function formatSelected(result: any) {
  const file = result?.selectedFile?.path ?? result?.selectedFilePath;
  const hunk = result?.selectedHunk?.index ?? result?.selectedHunkIndex;
  if (!file) return "selected: none";
  return `selected: ${file}${typeof hunk === "number" ? ` hunk ${hunk + 1}` : ""}`;
}

export function textContent(text: string) {
  return [{ type: "text" as const, text: truncateContent(text) }];
}

/** Summarize `hunk session list --json` without dumping session snapshots. */
export function formatSessionList(result: any) {
  const sessions = Array.isArray(result?.sessions) ? result.sessions : [];
  if (sessions.length === 0) {
    return "No active Hunk sessions.";
  }

  const lines = sessions.map((session: any) => {
    const title = session.title ?? "untitled";
    const repo = session.repoRoot ?? session.cwd ?? "unknown repo";
    return `- ${session.sessionId ?? "unknown"}: ${title} (${plural(session.fileCount ?? session.files?.length ?? 0, "file")}, ${repo})`;
  });

  return [`${plural(sessions.length, "active Hunk session")}:`, ...lines].join("\n");
}

/** Summarize `get` output for one live Hunk session. */
export function formatSessionGet(result: any) {
  const session = result?.session ?? result;
  const files = Array.isArray(session?.files) ? session.files : [];
  return [
    `Session ${session?.sessionId ?? "unknown"}: ${session?.title ?? "untitled"}`,
    `repo: ${session?.repoRoot ?? "-"}`,
    `path: ${session?.cwd ?? "-"}`,
    `${plural(session?.fileCount ?? files.length, "file")}, ${plural(hunkCount(files), "hunk")}`,
    formatSelected(session?.snapshot?.state ?? {}),
  ].join("\n");
}

/** Summarize current live focus. */
export function formatSessionContext(result: any) {
  const context = result?.context ?? result;
  const selectedFile = context?.selectedFile?.path ?? "none";
  const selectedHunk = context?.selectedHunk?.index;
  return [
    `Session ${context?.sessionId ?? "unknown"}: ${context?.title ?? "untitled"}`,
    `focus: ${selectedFile}${typeof selectedHunk === "number" ? ` hunk ${selectedHunk + 1}` : ""}`,
    `repo: ${context?.repoRoot ?? "-"}`,
    `live comments: ${context?.liveCommentCount ?? 0}`,
  ].join("\n");
}

/** Summarize exported review data by counts and identifiers only. */
export function formatSessionReview(
  result: any,
  options: { includePatch?: boolean; includeNotes?: boolean } = {},
) {
  const review = result?.review ?? result;
  const files = Array.isArray(review?.files) ? review.files : [];
  const patchesPresent = files.some((file: any) => typeof file.patch === "string");
  const noteCount = review?.reviewNoteCount ?? review?.reviewNotes?.length ?? 0;
  const lines = [
    `Review ${review?.sessionId ?? "unknown"}: ${review?.title ?? "untitled"}`,
    `${plural(files.length, "file")}, ${plural(hunkCount(files), "hunk")}`,
    `patches: ${options.includePatch || patchesPresent ? "included" : "not included"}; notes: ${
      options.includeNotes || review?.reviewNotes ? `included (${noteCount})` : `not included (${noteCount})`
    }`,
    formatSelected(review),
    ...files.slice(0, 20).map((file: any) => {
      return `- ${file.path ?? "unknown"}: +${file.additions ?? 0} -${file.deletions ?? 0}, ${plural(file.hunkCount ?? file.hunks?.length ?? 0, "hunk")}`;
    }),
  ];

  if (files.length > 20) {
    lines.push(`… ${files.length - 20} more files in details.result`);
  }

  return lines.join("\n");
}

export function formatNavigate(result: any) {
  const value = result?.result ?? result;
  return `Focused ${value?.filePath ?? "selected file"}${
    typeof value?.hunkIndex === "number" ? ` hunk ${value.hunkIndex + 1}` : ""
  }.`;
}

export function formatReload(result: any) {
  const value = result?.result ?? result;
  return `Reloaded ${value?.sessionId ?? "session"} with ${value?.title ?? "new review"} (${plural(
    value?.fileCount ?? 0,
    "file",
  )}). ${formatSelected(value)}.`;
}

export function formatCommentAdd(result: any) {
  const value = result?.result ?? result;
  return `Added comment ${value?.commentId ?? "unknown"} on ${value?.filePath ?? "unknown file"}:${
    value?.line ?? "?"
  }${typeof value?.hunkIndex === "number" ? ` (hunk ${value.hunkIndex + 1})` : ""}.`;
}

export function formatCommentApply(result: any) {
  const applied = Array.isArray(result?.result?.applied) ? result.result.applied : [];
  return `Applied ${plural(applied.length, "comment")}${
    applied.length > 0
      ? `: ${applied
          .slice(0, 10)
          .map((comment: any) => comment.commentId ?? "unknown")
          .join(", ")}${applied.length > 10 ? ", …" : ""}`
      : ""
  }.`;
}

export function formatCommentList(result: any) {
  const comments = Array.isArray(result?.comments) ? result.comments : [];
  if (comments.length === 0) {
    return "No matching comments.";
  }

  return [
    `${plural(comments.length, "matching comment")}:`,
    ...comments.slice(0, 20).map((comment: any) => {
      const id = comment.commentId ?? comment.noteId ?? "unknown";
      const line = comment.line ? `:${comment.line}` : "";
      return `- ${id} ${comment.filePath ?? "unknown file"}${line}: ${comment.summary ?? comment.body ?? ""}`;
    }),
    ...(comments.length > 20 ? [`… ${comments.length - 20} more comments in details.result`] : []),
  ].join("\n");
}

export function formatCommentRemove(result: any) {
  const value = result?.result ?? result;
  const remaining = value?.remainingCommentCount ?? 0;
  return `Removed comment ${value?.commentId ?? "unknown"}; ${plural(
    remaining,
    "comment",
  )} ${remainVerb(remaining)}.`;
}

export function formatCommentClear(result: any) {
  const value = result?.result ?? result;
  const scope = value?.filePath ? ` from ${value.filePath}` : "";
  const remaining = value?.remainingCommentCount ?? 0;
  return `Cleared ${plural(value?.removedCount ?? 0, "comment")}${scope}; ${plural(
    remaining,
    "comment",
  )} ${remainVerb(remaining)}.`;
}
