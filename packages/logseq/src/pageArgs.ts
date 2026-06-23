export interface NormalizedPageArg {
  raw: string;
  trimmed: string;
  page: string;
  unwrappedPageRef: boolean;
}

export function normalizePageArg(value: string, label = "page"): NormalizedPageArg {
  const raw = value;
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`${label} must be a non-empty Logseq page title.`);

  const startsWrapped = trimmed.startsWith("[[");
  const endsWrapped = trimmed.endsWith("]]");
  if (startsWrapped || endsWrapped) {
    const match = /^\[\[([^\[\]]+)\]\]$/u.exec(trimmed);
    if (!match?.[1]) {
      throw new Error(`${label} must be a plain page title or exactly one full Logseq page ref like [[Page Title]].`);
    }
    const page = match[1].trim();
    if (!page) throw new Error(`${label} page title must be non-empty after unwrapping the page ref.`);
    return { raw, trimmed, page, unwrappedPageRef: true };
  }

  if (/\[\[|\]\]/u.test(trimmed)) {
    throw new Error(`${label} must not contain a partial or embedded Logseq page ref; pass a plain page title or exactly [[Page Title]].`);
  }

  return { raw, trimmed, page: trimmed, unwrappedPageRef: false };
}

export function normalizeOptionalPageArg(value: string | undefined, label = "page"): NormalizedPageArg | undefined {
  return value === undefined ? undefined : normalizePageArg(value, label);
}

export function normalizePagePropertyValue(value: string): string {
  return normalizePageArg(value, "title property").page;
}
