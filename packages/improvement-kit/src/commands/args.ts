export function commandParts(args: unknown): string[] {
  const text = String(args ?? "").trim();
  if (!text) return [];
  const out: string[] = [];
  let current = "";
  let quote: "'" | '"' | undefined;
  let escaping = false;
  for (const ch of text) {
    if (escaping) { current += ch; escaping = false; continue; }
    if (ch === "\\") { escaping = true; continue; }
    if (quote) {
      if (ch === quote) quote = undefined;
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (/\s/.test(ch)) {
      if (current) { out.push(current); current = ""; }
      continue;
    }
    current += ch;
  }
  if (escaping) current += "\\";
  if (current) out.push(current);
  return out;
}

export function value(args: string[], name: string, fallback?: string): string | undefined {
  const eq = args.find(arg => arg.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
}

export function hasFlag(args: string[], name: string): boolean {
  return args.includes(`--${name}`) || args.some(arg => arg === `--${name}=true`);
}

export function nonFlags(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      if (!arg.includes("=") && args[i + 1] && !args[i + 1].startsWith("--")) i += 1;
    } else out.push(arg);
  }
  return out;
}

export function numberValue(args: string[], name: string, fallback: number): number {
  const raw = value(args, name);
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function parseTargetRef(raw: string | undefined): { type: string; id: string } | undefined {
  if (!raw) return undefined;
  const index = raw.indexOf(":");
  if (index <= 0 || index === raw.length - 1) throw new Error(`Invalid target ref ${raw}; expected type:id`);
  return { type: raw.slice(0, index), id: raw.slice(index + 1) };
}

export function splitCsv(raw: string | undefined): string[] {
  return raw?.split(",").map(item => item.trim()).filter(Boolean) ?? [];
}
