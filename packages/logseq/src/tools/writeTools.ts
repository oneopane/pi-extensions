import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, relative, resolve } from "node:path";
import { keyHint, type ExtensionAPI, type Theme } from "@earendil-works/pi-coding-agent";
import { FILE_HEADERS_ONLY, createTwoFilesPatch } from "diff";
import { withFileQueue } from "../fileQueue";
import { canonicalPageTitle, discoverDirectGraphFiles, journalDayFromTitle, listDirectJournals, readDirectGraphConfig, type DirectGraphFile } from "../directGraphDiscovery";
import { findPageFile, titleToPageFileName } from "../filename";
import { resolveGraph } from "../graph";
import { journalFileName } from "../journal";
import { insertChildBlock, insertSiblingBlock, updateBlockByUuid } from "../blockWrites";
import { appendBlockToContent, formatLogseqBlocks, markdownDocumentToLogseqBlocks, type LogseqBlockInput } from "../markdown";
import { recordLogseqMutation } from "../mutationAudit";
import { normalizePageArg } from "../pageArgs";
import { safeJoinForCreate } from "../paths";
import {
  AppendToJournalSchema,
  AppendToPageSchema,
  ApplyDryRunSchema,
  CreatePageSchema,
  EditPageSchema,
  InsertChildBlockSchema,
  FromMarkdownSchema,
  InsertSiblingBlockSchema,
  LogseqEditSchema,
  RenamePageSchema,
  UpdateBlockSchema,
  type AppendToJournalInput,
  type AppendToPageInput,
  type ApplyDryRunInput,
  type BlockInput,
  type CreatePageInput,
  type EditPageInput,
  type ExactTextEditInput,
  type FromMarkdownInput,
  type InsertChildBlockInput,
  type InsertSiblingBlockInput,
  type LogseqEditInput,
  type RenamePageInput,
  type UpdateBlockInput,
} from "../schemas";
import { textContent } from "./format";

interface PendingDryRun {
  id: string;
  legacyToolName: string;
  params: Record<string, unknown>;
  graphRoot: string;
  operation: LogseqEditInput["operation"];
  preview: unknown;
}

const pendingDryRuns = new Map<string, PendingDryRun>();
let latestDryRunId: string | undefined;

const LEGACY_WRITE_TOOL_NAMES = new Set([
  "logseq_create_page",
  "logseq_append_to_page",
  "logseq_edit_page",
  "logseq_from_markdown",
  "logseq_rename_page",
  "logseq_update_block",
  "logseq_insert_child_block",
  "logseq_insert_sibling_block",
  "logseq_append_to_journal",
]);

export function registerWriteTools(pi: ExtensionAPI, options: { exposeLegacyTools?: boolean } = {}) {
  const registeredWriteTools = new Map<string, any>();
  const register: ExtensionAPI["registerTool"] = (tool) => {
    registeredWriteTools.set(tool.name, tool);
    if (options.exposeLegacyTools || !LEGACY_WRITE_TOOL_NAMES.has(tool.name)) pi.registerTool(tool);
  };

  register({
    name: "logseq_create_page",
    label: "Logseq Create Page",
    description: "Create a new Logseq page Markdown file under pages/.",
    promptSnippet: "Create a new Logseq page Markdown file under pages/.",
    promptGuidelines: ["Use logseq_create_page only for new pages; use logseq_append_to_page to add blocks."],
    parameters: CreatePageSchema,
    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const input = params as CreatePageInput;
      const graph = await resolveGraph(input);
      const pageArg = normalizePageArg(input.page);
      const existing = await findPageFile(graph, pageArg.page);
      if (existing) throw new Error(`Logseq page already exists: ${pageArg.page}`);
      const fileName = titleToPageFileName(pageArg.page, ".md", await writeFileNameFormat(graph));
      const path = await safeJoinForCreate(graph, `pages/${fileName}`, { createParent: !input.dryRun });
      const content = normalizeInitialContent(input.content ?? "");
      if (!input.dryRun) {
        await withFileQueue(path, async () => {
          if (await exists(path)) throw new Error(`Logseq page already exists: ${pageArg.page}`);
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, content, "utf8");
        });
      }
      await recordLogseqMutation({ graph, ctx, toolCallId, toolName: "logseq_create_page", operation: "create_page", paths: [path], dryRun: Boolean(input.dryRun) });
      return { content: textContent(`${input.dryRun ? "Would create" : "Created"} Logseq page ${pageArg.page} at ${relative(graph.root, path)}`), details: { graphRoot: graph.root, input: pageArg, path, fileName, dryRun: Boolean(input.dryRun) } };
    },
  });

  register({
    name: "logseq_append_to_page",
    label: "Logseq Append Page",
    description: "Append Logseq blocks to an existing page, optionally creating it under pages/.",
    promptSnippet: "Append Logseq blocks to an existing page, optionally creating it under pages/.",
    parameters: AppendToPageSchema,
    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const input = params as AppendToPageInput;
      const graph = await resolveGraph(input);
      const pageArg = normalizePageArg(input.page);
      const existing = await findPageFile(graph, pageArg.page);
      if (!existing && !input.createIfMissing) throw new Error(`Logseq page not found: ${pageArg.page}`);
      const fileName = titleToPageFileName(pageArg.page, ".md", await writeFileNameFormat(graph));
      const path = existing?.path ?? (await safeJoinForCreate(graph, `pages/${fileName}`, { createParent: !input.dryRun }));
      const appended = formatLogseqBlocks(toMarkdownBlocks(input.blocks));
      if (!input.dryRun) {
        await withFileQueue(path, async () => {
          const before = await readFile(path, "utf8").catch(() => "");
          await writeFile(path, appendBlockToContent(before, toMarkdownBlocks(input.blocks)), "utf8");
        });
      }
      await recordLogseqMutation({ graph, ctx, toolCallId, toolName: "logseq_append_to_page", operation: "append_to_page", paths: [path], dryRun: Boolean(input.dryRun) });
      return { content: textContent(`${input.dryRun ? "Would append" : "Appended"} ${input.blocks.length} block(s) to ${relative(graph.root, path)}`), details: { graphRoot: graph.root, input: pageArg, path, appended, dryRun: Boolean(input.dryRun) } };
    },
  });

  register({
    name: "logseq_edit_page",
    label: "Logseq Edit Page",
    description: "Edit an existing Logseq page or journal with exact text replacements.",
    promptSnippet: "Edit a Logseq page or journal with exact oldText/newText replacements.",
    promptGuidelines: ["Use this when the target text is known but a block UUID is not.", "Read or search the target first so oldText can be copied exactly.", "Each oldText must match exactly once; merge overlapping or nearby edits.", "Use dryRun first when unsure."],
    parameters: EditPageSchema,
    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const input = params as EditPageInput;
      const graph = await resolveGraph(input);
      const target = await resolveExactTextEditTarget(graph, input);
      let before = "";
      let application: ExactTextEditApplication | undefined;
      if (input.dryRun) {
        before = await readFile(target.path, "utf8");
        application = applyExactTextEdits(before, input.edits);
      } else {
        await withFileQueue(target.path, async () => {
          before = await readFile(target.path, "utf8");
          application = applyExactTextEdits(before, input.edits);
          if (application.content !== before) await writeFile(target.path, application.content, "utf8");
        });
      }
      if (!application) throw new Error("Failed to apply Logseq text edits.");
      const patch = createExactTextEditPatch(target.relativePath, before, application.content);
      await recordLogseqMutation({ graph, ctx, toolCallId, toolName: "logseq_edit_page", operation: target.kind === "journal" ? "edit_journal" : "edit_page", paths: [target.path], dryRun: Boolean(input.dryRun) });
      return {
        content: textContent(`${input.dryRun ? "Would edit" : "Edited"} ${application.replacements.length} replacement(s) in ${target.relativePath}`),
        details: { graphRoot: graph.root, ...target, changed: before !== application.content, replacements: application.replacements, dryRun: Boolean(input.dryRun), diff: { before, after: application.content }, patch },
      };
    },
    renderResult(result, { expanded, isPartial }, theme) {
      if (isPartial) return textComponent(theme.fg("warning", "Editing Logseq page…"));
      const details = result.details as LogseqExactTextEditDetails | undefined;
      const fallback = result.content.filter((part) => part.type === "text").map((part) => part.text).join("\n");
      if (!details) return textComponent(fallback);
      const action = details.dryRun ? "Would edit" : "Edited";
      const statusColor = details.changed ? (details.dryRun ? "warning" : "success") : "dim";
      let output = theme.fg(statusColor, `${action} ${details.replacements.length} replacement(s) in ${details.relativePath}${details.changed ? "" : " (no changes)"}`);
      if (!expanded) {
        if (details.patch) output += theme.fg("dim", ` (${safeKeyHint("app.tools.expand", "view patch")})`);
        return textComponent(output);
      }
      output += details.patch ? `\n${renderUnifiedPatch(details.patch, theme)}` : `\n${theme.fg("dim", "No patch available because the edit produced no content changes.")}`;
      return textComponent(output);
    },
  });

  register({
    name: "logseq_from_markdown",
    label: "Logseq From Markdown",
    description: "Convert a normal Markdown file into Logseq blocks and append it to a page or journal.",
    promptSnippet: "Convert a Markdown file into Logseq blocks and write it to Logseq.",
    promptGuidelines: ["Use dryRun first for large imports.", "Use page for page targets or date for journal targets; do not provide both."],
    parameters: FromMarkdownSchema,
    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const input = params as FromMarkdownInput;
      if (input.page && input.date) throw new Error("Provide either page or date, not both.");
      const graph = await resolveGraph(input);
      const sourcePath = resolve(input.sourcePath);
      const source = await stat(sourcePath).catch(() => undefined);
      if (!source?.isFile()) throw new Error(`Markdown source file not found: ${input.sourcePath}`);
      if (!/\.(md|markdown)$/iu.test(sourcePath)) throw new Error("sourcePath must point to a .md or .markdown file.");
      const markdown = await readFile(sourcePath, "utf8");
      const blocks = markdownDocumentToLogseqBlocks(markdown);
      if (blocks.length === 0) throw new Error("Markdown file did not produce any Logseq blocks.");
      const appended = formatLogseqBlocks(blocks);
      let path: string;
      let operation: "from_markdown_page" | "from_markdown_journal";
      let pageInput: ReturnType<typeof normalizePageArg> | undefined;
      if (input.date) {
        const fileName = journalFileName(input.date);
        path = await safeJoinForCreate(graph, `journals/${fileName}`, { createParent: !input.dryRun });
        operation = "from_markdown_journal";
      } else {
        const pageArg = normalizePageArg(input.page ?? basename(sourcePath, extname(sourcePath)));
        pageInput = pageArg;
        const existing = await findPageFile(graph, pageArg.page);
        if (!existing && input.createIfMissing === false) throw new Error(`Logseq page not found: ${pageArg.page}`);
        const fileName = titleToPageFileName(pageArg.page, ".md", await writeFileNameFormat(graph));
        path = existing?.path ?? (await safeJoinForCreate(graph, `pages/${fileName}`, { createParent: !input.dryRun }));
        operation = "from_markdown_page";
      }
      if (!input.dryRun) {
        await withFileQueue(path, async () => {
          const before = await readFile(path, "utf8").catch(() => "");
          await writeFile(path, appendBlockToContent(before, blocks), "utf8");
        });
      }
      await recordLogseqMutation({ graph, ctx, toolCallId, toolName: "logseq_from_markdown", operation, paths: [path], dryRun: Boolean(input.dryRun) });
      return { content: textContent(`${input.dryRun ? "Would import" : "Imported"} ${blocks.length} block(s) from ${sourcePath} to ${relative(graph.root, path)}`), details: { graphRoot: graph.root, input: pageInput, sourcePath, path, blockCount: blocks.length, appended, dryRun: Boolean(input.dryRun) } };
    },
  });

  register({
    name: "logseq_rename_page",
    label: "Logseq Rename Page",
    description: "Rename a Logseq page file under pages/ and rewrite exact page references by default.",
    promptSnippet: "Rename a Logseq page file under pages/.",
    promptGuidelines: ["This renames the page file, optionally updates a leading title:: property, and rewrites exact [[fromPage]] references in pages and journals by default. Pass rewriteReferences: false to leave backlinks untouched."],
    parameters: RenamePageSchema,
    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const input = params as RenamePageInput;
      const graph = await resolveGraph(input);
      const fromPageArg = normalizePageArg(input.fromPage, "fromPage");
      const toPageArg = normalizePageArg(input.toPage, "toPage");
      if (canonicalPageTitle(fromPageArg.page) === canonicalPageTitle(toPageArg.page)) throw new Error("New page title must differ from existing page title.");
      const source = await findPageFile(graph, fromPageArg.page);
      if (!source) throw new Error(`Logseq page not found: ${fromPageArg.page}`);
      const existingTarget = await findPageFile(graph, toPageArg.page);
      if (existingTarget) throw new Error(`Target Logseq page already exists: ${toPageArg.page}`);
      const fileName = titleToPageFileName(toPageArg.page, source.extension, await writeFileNameFormat(graph));
      const targetPath = await safeJoinForCreate(graph, `pages/${fileName}`, { createParent: !input.dryRun });
      if (await exists(targetPath)) throw new Error(`Target Logseq page file already exists: ${relative(graph.root, targetPath)}`);
      const originalContent = await readFile(source.path, "utf8");
      const nextContent = input.updateTitleProperty === false ? originalContent : replaceLeadingTitleProperty(originalContent, toPageArg.page);
      const rewriteReferences = input.rewriteReferences !== false;
      const targetRewrite = rewriteReferences ? rewritePageReferences(nextContent, fromPageArg.page, toPageArg.page) : { content: nextContent, replacements: 0 };
      const targetContent = targetRewrite.content;
      const referenceUpdates: PageReferenceUpdate[] = targetRewrite.replacements > 0 ? [{ path: targetPath, relativePath: relative(graph.root, targetPath), replacements: targetRewrite.replacements }] : [];
      const referenceCandidates = rewriteReferences ? await pageReferenceRewriteCandidates(graph, source.path) : [];
      if (input.dryRun && rewriteReferences) {
        referenceUpdates.push(...(await previewPageReferenceRewrites(referenceCandidates, fromPageArg.page, toPageArg.page)));
      }
      if (!input.dryRun) {
        await withFileQueue(source.path, async () => {
          if (await exists(targetPath)) throw new Error(`Target Logseq page file already exists: ${relative(graph.root, targetPath)}`);
          await mkdir(dirname(targetPath), { recursive: true });
          await rename(source.path, targetPath);
          if (targetContent !== originalContent) await writeFile(targetPath, targetContent, "utf8");
        });
        if (rewriteReferences) {
          referenceUpdates.push(...(await applyPageReferenceRewrites(referenceCandidates, fromPageArg.page, toPageArg.page)));
        }
      }
      await recordLogseqMutation({ graph, ctx, toolCallId, toolName: "logseq_rename_page", operation: "rename_page", paths: uniquePaths([source.path, targetPath, ...referenceUpdates.map((update) => update.path)]), dryRun: Boolean(input.dryRun) });
      return {
        content: textContent(`${input.dryRun ? "Would rename" : "Renamed"} Logseq page ${fromPageArg.page} to ${toPageArg.page}`),
        details: {
          graphRoot: graph.root,
          input: { fromPage: fromPageArg, toPage: toPageArg },
          fromPath: source.path,
          toPath: targetPath,
          fileName,
          titlePropertyUpdated: nextContent !== originalContent,
          rewriteReferences,
          referencesUpdated: referenceUpdates.reduce((sum, update) => sum + update.replacements, 0),
          referenceUpdates,
          dryRun: Boolean(input.dryRun),
        },
      };
    },
  });

  register({
    name: "logseq_update_block",
    label: "Logseq Update Block",
    description: "Update a Markdown Logseq block by UUID with dry-run before/after output.",
    promptSnippet: "Update a Markdown Logseq block by UUID.",
    parameters: UpdateBlockSchema,
    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const input = params as UpdateBlockInput;
      const graph = await resolveGraph(input);
      const details = await updateBlockByUuid(graph, input.uuid, input.text, Boolean(input.dryRun));
      await recordLogseqMutation({ graph, ctx, toolCallId, toolName: "logseq_update_block", operation: "update_block", paths: [details.path], dryRun: Boolean(input.dryRun) });
      return { content: textContent(`${input.dryRun ? "Would update" : "Updated"} Logseq block ${input.uuid} in ${details.relativePath}`), details };
    },
  });

  register({
    name: "logseq_insert_child_block",
    label: "Logseq Insert Child Block",
    description: "Insert a child Markdown Logseq block under a parent UUID with dry-run before/after output.",
    promptSnippet: "Insert a child Markdown Logseq block under a parent UUID.",
    parameters: InsertChildBlockSchema,
    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const input = params as InsertChildBlockInput;
      const graph = await resolveGraph(input);
      const details = await insertChildBlock(graph, input.parentUuid, input.text, Boolean(input.dryRun));
      await recordLogseqMutation({ graph, ctx, toolCallId, toolName: "logseq_insert_child_block", operation: "insert_child_block", paths: [details.path], dryRun: Boolean(input.dryRun) });
      return { content: textContent(`${input.dryRun ? "Would insert" : "Inserted"} child block under ${input.parentUuid} in ${details.relativePath}`), details };
    },
  });

  register({
    name: "logseq_insert_sibling_block",
    label: "Logseq Insert Sibling Block",
    description: "Insert a sibling Markdown Logseq block before or after a UUID with dry-run before/after output.",
    promptSnippet: "Insert a sibling Markdown Logseq block before or after a UUID.",
    parameters: InsertSiblingBlockSchema,
    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const input = params as InsertSiblingBlockInput;
      const graph = await resolveGraph(input);
      const details = await insertSiblingBlock(graph, input.siblingUuid, input.text, input.position ?? "after", Boolean(input.dryRun));
      await recordLogseqMutation({ graph, ctx, toolCallId, toolName: "logseq_insert_sibling_block", operation: "insert_sibling_block", paths: [details.path], dryRun: Boolean(input.dryRun) });
      return { content: textContent(`${input.dryRun ? "Would insert" : "Inserted"} sibling block ${input.position ?? "after"} ${input.siblingUuid} in ${details.relativePath}`), details };
    },
  });

  register({
    name: "logseq_append_to_journal",
    label: "Logseq Append Journal",
    description: "Append Logseq blocks to a journal Markdown file under journals/.",
    promptSnippet: "Append Logseq blocks to a journal Markdown file under journals/.",
    parameters: AppendToJournalSchema,
    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const input = params as AppendToJournalInput;
      const graph = await resolveGraph(input);
      const fileName = journalFileName(input.date);
      const path = await safeJoinForCreate(graph, `journals/${fileName}`, { createParent: !input.dryRun });
      const appended = formatLogseqBlocks(toMarkdownBlocks(input.blocks));
      if (!input.dryRun) {
        await withFileQueue(path, async () => {
          const before = await readFile(path, "utf8").catch(() => "");
          await writeFile(path, appendBlockToContent(before, toMarkdownBlocks(input.blocks)), "utf8");
        });
      }
      await recordLogseqMutation({ graph, ctx, toolCallId, toolName: "logseq_append_to_journal", operation: "append_to_journal", paths: [path], dryRun: Boolean(input.dryRun) });
      return { content: textContent(`${input.dryRun ? "Would append" : "Appended"} ${input.blocks.length} block(s) to ${relative(graph.root, path)}`), details: { graphRoot: graph.root, path, appended, dryRun: Boolean(input.dryRun) } };
    },
  });

  register({
    name: "logseq_edit",
    label: "Logseq Edit Preview",
    description: "Preview a Logseq mutation. This tool always dry-runs; call logseq_apply_dry_run with the returned dryRunId to apply.",
    promptSnippet: "Preview a Logseq mutation and return a dryRunId for explicit apply.",
    promptGuidelines: ["Use logseq_edit for Logseq mutations; it always previews and never writes. Use logseq_apply_dry_run with the returned dryRunId only after reviewing the preview."],
    parameters: LogseqEditSchema,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const input = params as LogseqEditInput;
      const { legacyToolName, legacyParams } = buildLegacyDryRun(input);
      const graph = await resolveGraph(input);
      const legacyTool = registeredWriteTools.get(legacyToolName);
      if (!legacyTool) throw new Error(`Internal Logseq edit target is not registered: ${legacyToolName}`);
      const preview = await legacyTool.execute(toolCallId, legacyParams, signal, onUpdate, ctx);
      const dryRunId = `logseq-${randomUUID()}`;
      const pending: PendingDryRun = { id: dryRunId, legacyToolName, params: legacyParams, graphRoot: graph.root, operation: input.operation, preview };
      pendingDryRuns.set(dryRunId, pending);
      latestDryRunId = dryRunId;
      return {
        content: textContent(`${previewText(preview)}\n\nDry run id: ${dryRunId}\nApply with logseq_apply_dry_run { dryRunId: "${dryRunId}" }.`),
        details: { graphRoot: graph.root, dryRunId, operation: input.operation, legacyToolName, legacyParams, preview },
      };
    },
  });

  register({
    name: "logseq_apply_dry_run",
    label: "Logseq Apply Dry Run",
    description: "Apply a pending Logseq dry run produced by logseq_edit.",
    promptSnippet: "Apply a pending Logseq dry run by dryRunId.",
    promptGuidelines: ["Use logseq_apply_dry_run only with a dryRunId returned by the immediately reviewed logseq_edit result."],
    parameters: ApplyDryRunSchema,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const input = params as ApplyDryRunInput;
      const dryRunId = input.dryRunId || latestDryRunId;
      if (!dryRunId) throw new Error("No Logseq dry run id provided and no pending dry run is available.");
      const pending = pendingDryRuns.get(dryRunId);
      if (!pending) throw new Error(`Logseq dry run not found or already applied: ${dryRunId}`);
      const graph = await resolveGraph(input.graphRoot ? { graphRoot: input.graphRoot } : { graphRoot: pending.graphRoot });
      if (graph.root !== pending.graphRoot) throw new Error(`Dry run ${dryRunId} belongs to graph ${pending.graphRoot}, not ${graph.root}.`);
      const legacyTool = registeredWriteTools.get(pending.legacyToolName);
      if (!legacyTool) throw new Error(`Internal Logseq edit target is not registered: ${pending.legacyToolName}`);
      const applyParams = { ...pending.params, dryRun: false };
      const result = await legacyTool.execute(toolCallId, applyParams, signal, onUpdate, ctx);
      pendingDryRuns.delete(dryRunId);
      if (latestDryRunId === dryRunId) latestDryRunId = undefined;
      return { content: textContent(`${previewText(result)}\n\nApplied dry run: ${dryRunId}`), details: { graphRoot: graph.root, dryRunId, operation: pending.operation, legacyToolName: pending.legacyToolName, applied: true, result } };
    },
  });
}

function buildLegacyDryRun(input: LogseqEditInput): { legacyToolName: string; legacyParams: Record<string, unknown> } {
  const graphRoot = input.graphRoot;
  const base = graphRoot ? { graphRoot } : {};
  switch (input.operation) {
    case "create_page":
      requireField(input.page, "page", input.operation);
      return { legacyToolName: "logseq_create_page", legacyParams: { ...base, page: input.page, content: input.content, dryRun: true } };
    case "rename_page":
      requireField(input.fromPage, "fromPage", input.operation);
      requireField(input.toPage, "toPage", input.operation);
      return { legacyToolName: "logseq_rename_page", legacyParams: { ...base, fromPage: input.fromPage, toPage: input.toPage, updateTitleProperty: input.updateTitleProperty, rewriteReferences: input.rewriteReferences, dryRun: true } };
    case "append_blocks":
      if (!input.blocks) throw new Error("append_blocks requires blocks.");
      if (input.page && input.date) throw new Error("append_blocks accepts either page or date, not both.");
      if (input.date) return { legacyToolName: "logseq_append_to_journal", legacyParams: { ...base, date: input.date, blocks: input.blocks, dryRun: true } };
      requireField(input.page, "page", input.operation);
      return { legacyToolName: "logseq_append_to_page", legacyParams: { ...base, page: input.page, blocks: input.blocks, createIfMissing: input.createIfMissing, dryRun: true } };
    case "exact_text_edit":
      if (!input.edits) throw new Error("exact_text_edit requires edits.");
      if (input.page && input.date) throw new Error("exact_text_edit accepts either page or date, not both.");
      if (!input.page && !input.date) throw new Error("exact_text_edit requires page or date.");
      return { legacyToolName: "logseq_edit_page", legacyParams: { ...base, page: input.page, date: input.date, edits: input.edits, dryRun: true } };
    case "import_markdown":
      requireField(input.sourcePath, "sourcePath", input.operation);
      if (input.page && input.date) throw new Error("import_markdown accepts either page or date, not both.");
      return { legacyToolName: "logseq_from_markdown", legacyParams: { ...base, sourcePath: input.sourcePath, page: input.page, date: input.date, createIfMissing: input.createIfMissing, dryRun: true } };
    case "update_block":
      requireField(input.uuid, "uuid", input.operation);
      requireField(input.text, "text", input.operation);
      return { legacyToolName: "logseq_update_block", legacyParams: { ...base, uuid: input.uuid, text: input.text, dryRun: true } };
    case "insert_child_block":
      requireField(input.parentUuid, "parentUuid", input.operation);
      requireField(input.text, "text", input.operation);
      return { legacyToolName: "logseq_insert_child_block", legacyParams: { ...base, parentUuid: input.parentUuid, text: input.text, dryRun: true } };
    case "insert_sibling_block":
      requireField(input.siblingUuid, "siblingUuid", input.operation);
      requireField(input.text, "text", input.operation);
      return { legacyToolName: "logseq_insert_sibling_block", legacyParams: { ...base, siblingUuid: input.siblingUuid, text: input.text, position: input.position, dryRun: true } };
  }
}

function requireField(value: string | undefined, field: string, operation: string): asserts value is string {
  if (!value?.trim()) throw new Error(`${operation} requires ${field}.`);
}

function previewText(result: unknown): string {
  const content = (result as { content?: Array<{ type: string; text?: string }> })?.content;
  const text = content?.filter((part) => part.type === "text" && part.text).map((part) => part.text).join("\n").trim();
  return text || "Logseq dry run completed.";
}

async function writeFileNameFormat(graph: Awaited<ReturnType<typeof resolveGraph>>) {
  const config = await readDirectGraphConfig(graph);
  return config.fileNameFormatExplicit ? config.fileNameFormat : "triple-lowbar";
}

function normalizeInitialContent(content: string): string {
  if (!content) return "";
  return content.endsWith("\n") ? content : `${content}\n`;
}

function replaceLeadingTitleProperty(content: string, title: string): string {
  const lines = content.split(/\r?\n/u);
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  for (let index = 0; index < Math.min(lines.length, 20); index += 1) {
    if (!/^\s*title::/iu.test(lines[index])) continue;
    lines[index] = lines[index].replace(/^(\s*title::\s*).*/iu, `$1${title}`);
    return lines.join(newline);
  }
  return content;
}

interface ExactTextEditTarget {
  kind: "page" | "journal";
  path: string;
  relativePath: string;
  title: string;
}

interface ExactTextEditReplacement {
  editIndex: number;
  start: number;
  end: number;
  lineStart: number;
  lineEnd: number;
  oldTextChars: number;
  newTextChars: number;
}

interface ExactTextEditApplication {
  content: string;
  replacements: ExactTextEditReplacement[];
}

interface LogseqExactTextEditDetails extends ExactTextEditTarget {
  graphRoot: string;
  changed: boolean;
  replacements: ExactTextEditReplacement[];
  dryRun: boolean;
  diff: { before: string; after: string };
  patch: string;
}

async function resolveExactTextEditTarget(graph: Awaited<ReturnType<typeof resolveGraph>>, input: EditPageInput): Promise<ExactTextEditTarget> {
  const hasPage = Boolean(input.page?.trim());
  const hasDate = input.date !== undefined;
  if (hasPage === hasDate) throw new Error("Provide exactly one of page or date for logseq_edit_page.");
  if (hasPage) {
    const pageArg = normalizePageArg(input.page ?? "");
    const page = await findPageFile(graph, pageArg.page);
    if (!page) throw new Error(`Logseq page not found: ${pageArg.page}`);
    return { kind: "page", path: page.path, relativePath: relative(graph.root, page.path), title: page.title };
  }

  const requestedTitle = journalFileName(input.date).replace(/\.md$/u, "");
  const requestedDay = journalDayFromTitle(requestedTitle);
  const journal = (await listDirectJournals(graph)).find((entry) => entry.journalDay === requestedDay);
  if (!journal) throw new Error(`Logseq journal not found: ${input.date}`);
  return { kind: "journal", path: journal.absolutePath, relativePath: journal.relativePath, title: journal.title };
}

function applyExactTextEdits(content: string, edits: ExactTextEditInput[]): ExactTextEditApplication {
  const replacements = edits.map((edit, index) => locateExactTextEdit(content, edit, index));
  const sorted = [...replacements].sort((a, b) => a.start - b.start);
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (!previous || !current) continue;
    if (previous.end > current.start) {
      throw new Error(`Text edits overlap between edits ${previous.editIndex + 1} and ${current.editIndex + 1}; merge them into one replacement.`);
    }
  }

  let next = content;
  for (const replacement of [...replacements].sort((a, b) => b.start - a.start)) {
    next = `${next.slice(0, replacement.start)}${edits[replacement.editIndex]?.newText ?? ""}${next.slice(replacement.end)}`;
  }
  return { content: next, replacements };
}

function locateExactTextEdit(content: string, edit: ExactTextEditInput, index: number): ExactTextEditReplacement {
  if (!edit.oldText) throw new Error(`Edit ${index + 1} oldText must be non-empty.`);
  const start = content.indexOf(edit.oldText);
  if (start === -1) throw new Error(`Edit ${index + 1} oldText was not found in the target file.`);
  if (content.indexOf(edit.oldText, start + edit.oldText.length) !== -1) {
    throw new Error(`Edit ${index + 1} oldText must match exactly once in the target file.`);
  }
  const end = start + edit.oldText.length;
  return { editIndex: index, start, end, lineStart: lineNumberAt(content, start), lineEnd: lineNumberAt(content, Math.max(start, end - 1)), oldTextChars: edit.oldText.length, newTextChars: edit.newText.length };
}

function lineNumberAt(content: string, index: number): number {
  let line = 1;
  for (let cursor = 0; cursor < index; cursor += 1) {
    if (content.charCodeAt(cursor) === 10) line += 1;
  }
  return line;
}

function createExactTextEditPatch(relativePath: string, before: string, after: string): string {
  if (before === after) return "";
  return createTwoFilesPatch(relativePath, relativePath, before, after, undefined, undefined, { context: 4, headerOptions: FILE_HEADERS_ONLY });
}

function safeKeyHint(keybinding: Parameters<typeof keyHint>[0], description: string): string {
  try {
    return keyHint(keybinding, description);
  } catch {
    return description;
  }
}

function renderUnifiedPatch(patch: string, theme: Theme): string {
  return patch.trimEnd().split("\n").map((line) => {
    if (line.startsWith("+") && !line.startsWith("+++")) return theme.fg("toolDiffAdded", line);
    if (line.startsWith("-") && !line.startsWith("---")) return theme.fg("toolDiffRemoved", line);
    if (line.startsWith("@@")) return theme.fg("accent", line);
    if (line.startsWith("---") || line.startsWith("+++") || line.startsWith("Index:")) return theme.fg("muted", line);
    return theme.fg("toolDiffContext", line);
  }).join("\n");
}

function textComponent(text: string) {
  return {
    invalidate() {},
    render(width: number) {
      return text.split("\n").map((line) => truncateAnsiLine(line, width));
    },
  };
}

function truncateAnsiLine(line: string, width: number): string {
  if (width <= 0) return "";
  let visible = 0;
  let output = "";
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === "\u001b") {
      const match = /^\u001b\[[0-9;]*m/u.exec(line.slice(index));
      if (match?.[0]) {
        output += match[0];
        index += match[0].length - 1;
        continue;
      }
    }
    if (visible >= width) return `${output}\u001b[0m`;
    output += char;
    visible += 1;
  }
  return output;
}

interface PageReferenceUpdate {
  path: string;
  relativePath: string;
  replacements: number;
}

async function pageReferenceRewriteCandidates(graph: Awaited<ReturnType<typeof resolveGraph>>, sourcePath: string): Promise<DirectGraphFile[]> {
  const files = await discoverDirectGraphFiles(graph);
  return files.filter((file) => (file.kind === "page" || file.kind === "journal") && file.absolutePath !== sourcePath);
}

async function previewPageReferenceRewrites(candidates: DirectGraphFile[], fromPage: string, toPage: string): Promise<PageReferenceUpdate[]> {
  const updates: PageReferenceUpdate[] = [];
  for (const file of candidates) {
    const content = await readFile(file.absolutePath, "utf8");
    const rewrite = rewritePageReferences(content, fromPage, toPage);
    if (rewrite.replacements === 0) continue;
    updates.push({ path: file.absolutePath, relativePath: file.relativePath, replacements: rewrite.replacements });
  }
  return updates;
}

async function applyPageReferenceRewrites(candidates: DirectGraphFile[], fromPage: string, toPage: string): Promise<PageReferenceUpdate[]> {
  const updates: PageReferenceUpdate[] = [];
  for (const file of candidates) {
    await withFileQueue(file.absolutePath, async () => {
      const content = await readFile(file.absolutePath, "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return "";
        throw error;
      });
      const rewrite = rewritePageReferences(content, fromPage, toPage);
      if (rewrite.replacements === 0) return;
      await writeFile(file.absolutePath, rewrite.content, "utf8");
      updates.push({ path: file.absolutePath, relativePath: file.relativePath, replacements: rewrite.replacements });
    });
  }
  return updates;
}

function rewritePageReferences(content: string, fromPage: string, toPage: string): { content: string; replacements: number } {
  const fromCanonical = canonicalPageTitle(fromPage);
  const toTitle = toPage.trim();
  let replacements = 0;
  const rewritten = content.replace(/\[\[([^\[\]]+)\]\]/gu, (match: string, ref: string) => {
    if (canonicalPageTitle(ref) !== fromCanonical) return match;
    replacements += 1;
    return `[[${toTitle}]]`;
  });
  return { content: rewritten, replacements };
}

function uniquePaths(paths: string[]): string[] {
  return [...new Set(paths)];
}

async function exists(path: string): Promise<boolean> {
  return Boolean(await stat(path).catch(() => undefined));
}

function toMarkdownBlocks(blocks: BlockInput[]): Array<string | LogseqBlockInput> {
  return blocks as Array<string | LogseqBlockInput>;
}
