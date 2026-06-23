import { Type } from "@earendil-works/pi-ai";

const strict = { additionalProperties: false } as const;

export const GraphRefSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
  },
  strict,
);

export const PageRefSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    page: Type.String({ description: "Logseq page title." }),
    maxChars: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000, description: "Maximum page content characters to return before truncating." })),
  },
  strict,
);

export const JournalRefSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    date: Type.Optional(Type.String({ description: "Journal date as YYYY-MM-DD. Defaults to today." })),
  },
  strict,
);

export const SearchSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    query: Type.String({ description: "Literal text query." }),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "Maximum matches to return." })),
  },
  strict,
);

export const PageBlocksSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    page: Type.String({ description: "Logseq page title." }),
    maxChars: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000, description: "Maximum serialized block-tree characters to return before truncating." })),
  },
  strict,
);

export const BlockSearchSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    query: Type.String({ description: "Literal text query for parsed Logseq blocks." }),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "Maximum block matches to return." })),
  },
  strict,
);

export const QueryLimitSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "Maximum results to return." })),
  },
  strict,
);

export const AgendaQuerySchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    date: Type.Optional(Type.String({ description: "Agenda date as YYYY-MM-DD. If omitted, returns all scheduled/deadline blocks." })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "Maximum agenda entries to return." })),
  },
  strict,
);

export const PageRefQuerySchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    page: Type.String({ description: "Page reference to query." }),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "Maximum matching blocks to return." })),
  },
  strict,
);

export const BlockBacklinksSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    uuid: Type.String({ description: "Block UUID to query backlinks for." }),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "Maximum backlink blocks to return." })),
  },
  strict,
);

export const PropertyQuerySchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    key: Type.String({ description: "Normalized property key to query." }),
    value: Type.Optional(Type.String({ description: "Optional exact property value to match." })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "Maximum property matches to return." })),
  },
  strict,
);

export const NamespaceQuerySchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    namespace: Type.Optional(Type.String({ description: "Optional namespace prefix, such as projects." })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "Maximum namespace entries to return." })),
  },
  strict,
);

export const MutationQuerySchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    sessionFile: Type.Optional(Type.String({ description: "Filter mutations to one Pi session file." })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "Maximum mutation records to return." })),
  },
  strict,
);

export const BlockInputSchema = Type.Object(
  {
    text: Type.String({ minLength: 1, description: "Block text." }),
    children: Type.Optional(Type.Array(Type.Any(), { description: "Nested child blocks using the same shape." })),
  },
  strict,
);

export const ExactTextEditSchema = Type.Object(
  {
    oldText: Type.String({ minLength: 1, description: "Exact existing text to replace. Must match exactly once in the target file." }),
    newText: Type.String({ description: "Replacement text. Use an empty string to delete oldText." }),
  },
  strict,
);

export const EditPageSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    page: Type.Optional(Type.String({ description: "Existing Logseq page title to edit. Mutually exclusive with date." })),
    date: Type.Optional(Type.String({ description: "Existing journal date as YYYY-MM-DD to edit. Mutually exclusive with page." })),
    edits: Type.Array(ExactTextEditSchema, { minItems: 1, description: "Exact text replacements to apply." }),
    dryRun: Type.Optional(Type.Boolean({ description: "Preview the edit with before/after content without changing files." })),
  },
  strict,
);

export const CreatePageSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    page: Type.String({ description: "Logseq page title to create." }),
    content: Type.Optional(Type.String({ description: "Initial raw Markdown content. If omitted, creates an empty page." })),
    dryRun: Type.Optional(Type.Boolean({ description: "Preview the write without changing files." })),
  },
  strict,
);

export const AppendToPageSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    page: Type.String({ description: "Logseq page title." }),
    blocks: Type.Array(Type.Union([Type.String(), BlockInputSchema]), { minItems: 1, description: "Blocks to append." }),
    createIfMissing: Type.Optional(Type.Boolean({ description: "Create the page if it does not already exist." })),
    dryRun: Type.Optional(Type.Boolean({ description: "Preview the write without changing files." })),
  },
  strict,
);

export const AppendToJournalSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    date: Type.Optional(Type.String({ description: "Journal date as YYYY-MM-DD. Defaults to today." })),
    blocks: Type.Array(Type.Union([Type.String(), BlockInputSchema]), { minItems: 1, description: "Blocks to append." }),
    dryRun: Type.Optional(Type.Boolean({ description: "Preview the write without changing files." })),
  },
  strict,
);

export const RenamePageSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    fromPage: Type.String({ description: "Existing Logseq page title to rename." }),
    toPage: Type.String({ description: "New Logseq page title." }),
    updateTitleProperty: Type.Optional(Type.Boolean({ description: "Update a leading title:: property when present. Defaults to true." })),
    rewriteReferences: Type.Optional(Type.Boolean({ description: "Rewrite exact [[fromPage]] page references in pages and journals. Defaults to true." })),
    dryRun: Type.Optional(Type.Boolean({ description: "Preview the rename without changing files." })),
  },
  strict,
);

export const FromMarkdownSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    sourcePath: Type.String({ description: "Markdown file to import/convert into Logseq blocks." }),
    page: Type.Optional(Type.String({ description: "Target Logseq page title. Defaults to source file basename without .md." })),
    date: Type.Optional(Type.String({ description: "Target journal date as YYYY-MM-DD. Mutually exclusive with page." })),
    createIfMissing: Type.Optional(Type.Boolean({ description: "Create the target page if it does not exist. Defaults to true." })),
    dryRun: Type.Optional(Type.Boolean({ description: "Preview the conversion/write without changing files." })),
  },
  strict,
);

export const UpdateBlockSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    uuid: Type.String({ description: "Block UUID to update." }),
    text: Type.String({ minLength: 1, description: "Replacement block text." }),
    dryRun: Type.Optional(Type.Boolean({ description: "Preview the write with before/after content without changing files." })),
  },
  strict,
);

export const InsertChildBlockSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    parentUuid: Type.String({ description: "Parent block UUID." }),
    text: Type.String({ minLength: 1, description: "New child block text." }),
    dryRun: Type.Optional(Type.Boolean({ description: "Preview the write with before/after content without changing files." })),
  },
  strict,
);

export const InsertSiblingBlockSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    siblingUuid: Type.String({ description: "Sibling block UUID." }),
    text: Type.String({ minLength: 1, description: "New sibling block text." }),
    position: Type.Optional(Type.Union([Type.Literal("before"), Type.Literal("after")], { description: "Insert before or after the sibling. Defaults to after." })),
    dryRun: Type.Optional(Type.Boolean({ description: "Preview the write with before/after content without changing files." })),
  },
  strict,
);

export const LogseqEditSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root." })),
    operation: Type.Union([
      Type.Literal("create_page"),
      Type.Literal("rename_page"),
      Type.Literal("append_blocks"),
      Type.Literal("exact_text_edit"),
      Type.Literal("import_markdown"),
      Type.Literal("update_block"),
      Type.Literal("insert_child_block"),
      Type.Literal("insert_sibling_block"),
    ], { description: "Logseq edit operation to preview. This tool always performs a dry run." }),
    page: Type.Optional(Type.String({ description: "Target Logseq page title." })),
    date: Type.Optional(Type.String({ description: "Target journal date as YYYY-MM-DD." })),
    fromPage: Type.Optional(Type.String({ description: "Existing Logseq page title to rename." })),
    toPage: Type.Optional(Type.String({ description: "New Logseq page title." })),
    content: Type.Optional(Type.String({ description: "Initial raw Markdown content for create_page." })),
    blocks: Type.Optional(Type.Array(Type.Union([Type.String(), BlockInputSchema]), { minItems: 1, description: "Blocks to append." })),
    edits: Type.Optional(Type.Array(ExactTextEditSchema, { minItems: 1, description: "Exact text replacements to apply." })),
    sourcePath: Type.Optional(Type.String({ description: "Markdown file to import/convert into Logseq blocks." })),
    createIfMissing: Type.Optional(Type.Boolean({ description: "Create the target page if it does not exist for append/import operations." })),
    updateTitleProperty: Type.Optional(Type.Boolean({ description: "Update a leading title:: property during rename. Defaults to true." })),
    rewriteReferences: Type.Optional(Type.Boolean({ description: "Rewrite exact [[fromPage]] page references during rename. Defaults to true." })),
    uuid: Type.Optional(Type.String({ description: "Block UUID to update." })),
    parentUuid: Type.Optional(Type.String({ description: "Parent block UUID for child insert." })),
    siblingUuid: Type.Optional(Type.String({ description: "Sibling block UUID for sibling insert." })),
    text: Type.Optional(Type.String({ minLength: 1, description: "Replacement or inserted block text." })),
    position: Type.Optional(Type.Union([Type.Literal("before"), Type.Literal("after")], { description: "Insert before or after the sibling. Defaults to after." })),
  },
  strict,
);

export const ApplyDryRunSchema = Type.Object(
  {
    graphRoot: Type.Optional(Type.String({ description: "Explicit Logseq graph root. Must match the dry run graph when provided." })),
    dryRunId: Type.String({ minLength: 1, description: "Dry-run id returned by logseq_edit." }),
  },
  strict,
);

export type GraphRefInput = { graphRoot?: string };
export type PageRefInput = GraphRefInput & { page: string; maxChars?: number };
export type JournalRefInput = GraphRefInput & { date?: string };
export type SearchInput = GraphRefInput & { query: string; limit?: number };
export type PageBlocksInput = GraphRefInput & { page: string; maxChars?: number };
export type BlockSearchInput = GraphRefInput & { query: string; limit?: number };
export type QueryLimitInput = GraphRefInput & { limit?: number };
export type AgendaQueryInput = GraphRefInput & { date?: string; limit?: number };
export type PageRefQueryInput = GraphRefInput & { page: string; limit?: number };
export type BlockBacklinksInput = GraphRefInput & { uuid: string; limit?: number };
export type PropertyQueryInput = GraphRefInput & { key: string; value?: string; limit?: number };
export type NamespaceQueryInput = GraphRefInput & { namespace?: string; limit?: number };
export type MutationQueryInput = GraphRefInput & { sessionFile?: string; limit?: number };
export type BlockInput = string | { text: string; children?: BlockInput[] };
export type ExactTextEditInput = { oldText: string; newText: string };
export type EditPageInput = GraphRefInput & { page?: string; date?: string; edits: ExactTextEditInput[]; dryRun?: boolean };
export type CreatePageInput = GraphRefInput & { page: string; content?: string; dryRun?: boolean };
export type AppendToPageInput = GraphRefInput & { page: string; blocks: BlockInput[]; createIfMissing?: boolean; dryRun?: boolean };
export type AppendToJournalInput = GraphRefInput & { date?: string; blocks: BlockInput[]; dryRun?: boolean };
export type RenamePageInput = GraphRefInput & { fromPage: string; toPage: string; updateTitleProperty?: boolean; rewriteReferences?: boolean; dryRun?: boolean };
export type FromMarkdownInput = GraphRefInput & { sourcePath: string; page?: string; date?: string; createIfMissing?: boolean; dryRun?: boolean };
export type UpdateBlockInput = GraphRefInput & { uuid: string; text: string; dryRun?: boolean };
export type InsertChildBlockInput = GraphRefInput & { parentUuid: string; text: string; dryRun?: boolean };
export type InsertSiblingBlockInput = GraphRefInput & { siblingUuid: string; text: string; position?: "before" | "after"; dryRun?: boolean };
export type LogseqEditOperation = "create_page" | "rename_page" | "append_blocks" | "exact_text_edit" | "import_markdown" | "update_block" | "insert_child_block" | "insert_sibling_block";
export type LogseqEditInput = GraphRefInput & {
  operation: LogseqEditOperation;
  page?: string;
  date?: string;
  fromPage?: string;
  toPage?: string;
  content?: string;
  blocks?: BlockInput[];
  edits?: ExactTextEditInput[];
  sourcePath?: string;
  createIfMissing?: boolean;
  updateTitleProperty?: boolean;
  rewriteReferences?: boolean;
  uuid?: string;
  parentUuid?: string;
  siblingUuid?: string;
  text?: string;
  position?: "before" | "after";
};
export type ApplyDryRunInput = GraphRefInput & { dryRunId: string };
