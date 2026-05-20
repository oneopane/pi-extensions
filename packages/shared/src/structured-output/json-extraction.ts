export interface JsonCandidate<T = unknown> {
  text: string;
  value?: T;
  ok: boolean;
  error?: string;
  source: "raw" | "fenced" | "embedded";
}

export interface JsonCandidateExtractionOptions {
  parse?: (text: string) => unknown;
}

function unique(values: Array<{ text: string; source: JsonCandidate["source"] }>): Array<{ text: string; source: JsonCandidate["source"] }> {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.text.trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function fencedJsonCandidates(text: string): Array<{ text: string; source: JsonCandidate["source"] }> {
  const candidates: Array<{ text: string; source: JsonCandidate["source"] }> = [];
  const fencePattern = /```(?:json|JSON)?\s*([\s\S]*?)\s*```/g;
  for (const match of text.matchAll(fencePattern)) {
    if (match[1]?.trim()) candidates.push({ text: match[1].trim(), source: "fenced" });
  }
  return candidates;
}

function balancedEmbeddedCandidates(text: string): Array<{ text: string; source: JsonCandidate["source"] }> {
  const candidates: Array<{ text: string; source: JsonCandidate["source"] }> = [];
  for (let start = 0; start < text.length; start += 1) {
    const open = text[start];
    if (open !== "{" && open !== "[") continue;
    const close = open === "{" ? "}" : "]";
    const stack: string[] = [];
    let inString = false;
    let escaping = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (escaping) { escaping = false; continue; }
      if (ch === "\\" && inString) { escaping = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === "{" || ch === "[") stack.push(ch === "{" ? "}" : "]");
      else if (ch === "}" || ch === "]") {
        if (stack.at(-1) !== ch) break;
        stack.pop();
        if (stack.length === 0) {
          if (ch === close) candidates.push({ text: text.slice(start, i + 1).trim(), source: "embedded" });
          break;
        }
      }
    }
  }
  return candidates;
}

export function extractJsonCandidatesFromText(text: string | undefined | null, options: JsonCandidateExtractionOptions = {}): JsonCandidate[] {
  const trimmed = text?.trim();
  if (!trimmed) return [];
  const parse = options.parse ?? JSON.parse;
  const rawLooksJson = trimmed.startsWith("{") || trimmed.startsWith("[");
  const candidates = unique([
    ...(rawLooksJson ? [{ text: trimmed, source: "raw" as const }] : []),
    ...fencedJsonCandidates(trimmed),
    ...balancedEmbeddedCandidates(trimmed),
  ]);
  return candidates.map((candidate) => {
    try {
      return { ...candidate, ok: true, value: parse(candidate.text) };
    } catch (error) {
      return { ...candidate, ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
}
