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

export type GraphRefInput = { graphRoot?: string };
export type PageRefInput = GraphRefInput & { page: string };
export type JournalRefInput = GraphRefInput & { date?: string };
export type SearchInput = GraphRefInput & { query: string; limit?: number };
export type PageBlocksInput = GraphRefInput & { page: string };
export type BlockSearchInput = GraphRefInput & { query: string; limit?: number };
export type BlockInput = string | { text: string; children?: BlockInput[] };
export type CreatePageInput = GraphRefInput & { page: string; content?: string; dryRun?: boolean };
export type AppendToPageInput = GraphRefInput & { page: string; blocks: BlockInput[]; createIfMissing?: boolean; dryRun?: boolean };
export type AppendToJournalInput = GraphRefInput & { date?: string; blocks: BlockInput[]; dryRun?: boolean };
