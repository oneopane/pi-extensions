export type PromptContext = { input: unknown; agentId?: string; invocationId?: string; [key: string]: unknown };

export type PromptFragment =
  | { kind: "text"; text: string }
  | { kind: "ref"; id: string }
  | { kind: "file"; path: string }
  | { kind: "template"; render: (ctx: PromptContext) => string | Promise<string> }
  | { kind: "section"; title: string; fragments: PromptFragment[] }
  | { kind: "compose"; fragments: PromptFragment[] }
  | { kind: "when"; predicate: (ctx: PromptContext) => boolean | Promise<boolean>; fragment: PromptFragment }
  | { kind: "unless"; predicate: (ctx: PromptContext) => boolean | Promise<boolean>; fragment: PromptFragment }
  | { kind: "firstAvailable"; fragments: PromptFragment[] }
  | { kind: "dedupe"; fragments: PromptFragment[] }
  | { kind: "truncate"; maxBytes: number; fragment: PromptFragment }
  | { kind: "map"; items: unknown[]; renderItem: (item: unknown, index: number) => PromptFragment }
  | { kind: "join"; fragments: PromptFragment[]; separator: string };

export interface PromptDefinition {
  readonly __pamDefinition: "prompt";
  id: string;
  description?: string;
  tags?: string[];
  content: string | PromptFragment;
}

function asFragments(fragmentOrFragments: PromptFragment | PromptFragment[]): PromptFragment[] { return Array.isArray(fragmentOrFragments) ? fragmentOrFragments : [fragmentOrFragments]; }
function byteTruncate(value: string, maxBytes: number): string { return Buffer.byteLength(value, "utf8") <= maxBytes ? value : Buffer.from(value).subarray(0, maxBytes).toString("utf8"); }

export const prompt = {
  text(text: string): PromptFragment { return { kind: "text", text }; },
  ref(id: string): PromptFragment { return { kind: "ref", id }; },
  file(path: string): PromptFragment { return { kind: "file", path }; },
  template(render: (ctx: PromptContext) => string | Promise<string>): PromptFragment { return { kind: "template", render }; },
  section(title: string, fragmentOrFragments: PromptFragment | PromptFragment[]): PromptFragment { return { kind: "section", title, fragments: asFragments(fragmentOrFragments) }; },
  compose(fragments: PromptFragment[]): PromptFragment { return { kind: "compose", fragments }; },
  when(predicate: (ctx: PromptContext) => boolean | Promise<boolean>, fragment: PromptFragment): PromptFragment { return { kind: "when", predicate, fragment }; },
  unless(predicate: (ctx: PromptContext) => boolean | Promise<boolean>, fragment: PromptFragment): PromptFragment { return { kind: "unless", predicate, fragment }; },
  firstAvailable(fragments: PromptFragment[]): PromptFragment { return { kind: "firstAvailable", fragments }; },
  dedupe(fragments: PromptFragment[]): PromptFragment { return { kind: "dedupe", fragments }; },
  truncate(maxBytes: number, fragment: PromptFragment): PromptFragment { return { kind: "truncate", maxBytes, fragment }; },
  map<T>(items: T[], renderItem: (item: T, index: number) => PromptFragment): PromptFragment { return { kind: "map", items, renderItem: renderItem as (item: unknown, index: number) => PromptFragment }; },
  join(fragments: PromptFragment[], separator: string): PromptFragment { return { kind: "join", fragments, separator }; }
};

export async function renderPromptFragment(fragment: string | PromptFragment | undefined, ctx: PromptContext, refs: Map<string, PromptDefinition> = new Map()): Promise<string> {
  if (!fragment) return "";
  if (typeof fragment === "string") return fragment;
  switch (fragment.kind) {
    case "text": return fragment.text;
    case "ref": {
      const ref = refs.get(fragment.id);
      if (!ref) throw new Error(`Unknown prompt ref: ${fragment.id}`);
      return renderPromptFragment(ref.content, ctx, refs);
    }
    case "file": throw new Error("prompt.file rendering requires registry file resolution and is not available in the SDK foundation renderer");
    case "template": return fragment.render(ctx);
    case "section": {
      const body = (await Promise.all(fragment.fragments.map(item => renderPromptFragment(item, ctx, refs)))).filter(Boolean).join("\n\n");
      return body ? `## ${fragment.title}\n\n${body}` : "";
    }
    case "compose": return (await Promise.all(fragment.fragments.map(item => renderPromptFragment(item, ctx, refs)))).filter(Boolean).join("\n\n");
    case "when": return await fragment.predicate(ctx) ? renderPromptFragment(fragment.fragment, ctx, refs) : "";
    case "unless": return await fragment.predicate(ctx) ? "" : renderPromptFragment(fragment.fragment, ctx, refs);
    case "firstAvailable": {
      for (const item of fragment.fragments) { const rendered = await renderPromptFragment(item, ctx, refs); if (rendered.trim()) return rendered; }
      return "";
    }
    case "dedupe": return [...new Set((await Promise.all(fragment.fragments.map(item => renderPromptFragment(item, ctx, refs)))).filter(Boolean))].join("\n\n");
    case "truncate": return byteTruncate(await renderPromptFragment(fragment.fragment, ctx, refs), fragment.maxBytes);
    case "map": return (await Promise.all(fragment.items.map((item, index) => renderPromptFragment(fragment.renderItem(item, index), ctx, refs)))).filter(Boolean).join("\n\n");
    case "join": return (await Promise.all(fragment.fragments.map(item => renderPromptFragment(item, ctx, refs)))).filter(Boolean).join(fragment.separator);
  }
}
