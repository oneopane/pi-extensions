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

export const BlockInputSchema = Type.Object(
  {
    text: Type.String({ minLength: 1, description: "Block text." }),
    children: Type.Optional(Type.Array(Type.Any(), { description: "Nested child blocks using the same shape." })),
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
    dryRun: Type.Optional(Type.Boolean({ description: "Preview the rename without changing files." })),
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
export type BlockInput = string | { text: string; children?: BlockInput[] };
export type CreatePageInput = GraphRefInput & { page: string; content?: string; dryRun?: boolean };
export type AppendToPageInput = GraphRefInput & { page: string; blocks: BlockInput[]; createIfMissing?: boolean; dryRun?: boolean };
export type AppendToJournalInput = GraphRefInput & { date?: string; blocks: BlockInput[]; dryRun?: boolean };
export type RenamePageInput = GraphRefInput & { fromPage: string; toPage: string; updateTitleProperty?: boolean; dryRun?: boolean };
export type UpdateBlockInput = GraphRefInput & { uuid: string; text: string; dryRun?: boolean };
export type InsertChildBlockInput = GraphRefInput & { parentUuid: string; text: string; dryRun?: boolean };
export type InsertSiblingBlockInput = GraphRefInput & { siblingUuid: string; text: string; position?: "before" | "after"; dryRun?: boolean };
