import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { StoreEvent } from "../improvement/types";
import { id, nowIso } from "./ids";

export function createStoreEvent<TPayload>(type: string, payload: TPayload, options: Partial<Pick<StoreEvent<TPayload>, "id" | "timestamp">> = {}): StoreEvent<TPayload> {
  return {
    id: options.id ?? id("evt"),
    type,
    timestamp: options.timestamp ?? nowIso(),
    payload
  };
}

export async function appendJsonl(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(value)}\n`, { flag: "a", mode: 0o600 });
}

export async function readJsonl<T = unknown>(path: string): Promise<T[]> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error: any) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
  const out: T[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      out.push(JSON.parse(line) as T);
    } catch (error) {
      throw new Error(`Malformed JSONL at ${path}:${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return out;
}
