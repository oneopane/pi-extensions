import { createHash } from "node:crypto";

const SAFE_KEY_HASH_LENGTH = 12;
const SAFE_KEY_READABLE_LENGTH = 80;
const RESERVED_FILE_NAMES = new Set([
  "",
  ".",
  "..",
  "aux",
  "com1",
  "com2",
  "com3",
  "com4",
  "com5",
  "com6",
  "com7",
  "com8",
  "com9",
  "con",
  "lpt1",
  "lpt2",
  "lpt3",
  "lpt4",
  "lpt5",
  "lpt6",
  "lpt7",
  "lpt8",
  "lpt9",
  "nul",
  "prn",
]);

export function stableStringify(value: unknown): string {
  return stringifyJsonValue(value, "$", new Set<object>());
}

export function sha256Json(value: unknown): string {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

export function safeKey(value: string): string {
  const hash = createHash("sha256").update(value).digest("hex").slice(0, SAFE_KEY_HASH_LENGTH);
  let readable = value
    .normalize("NFKC")
    .replace(/[\\/:]+/g, "-")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, SAFE_KEY_READABLE_LENGTH)
    .replace(/[._-]+$/g, "");

  if (RESERVED_FILE_NAMES.has(readable.toLowerCase())) readable = "key";
  return `${readable}-${hash}`;
}

function stringifyJsonValue(value: unknown, path: string, seen: Set<object>): string {
  if (value === null) return "null";

  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`${path} must be a finite number`);
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "bigint":
    case "function":
    case "symbol":
    case "undefined":
      throw new TypeError(`${path} is not JSON-compatible`);
    case "object":
      return stringifyJsonObject(value, path, seen);
  }

  throw new TypeError(`${path} has unsupported JSON value type`);
}

function stringifyJsonObject(value: object, path: string, seen: Set<object>): string {
  if (seen.has(value)) throw new TypeError(`${path} contains a circular reference`);
  seen.add(value);

  try {
    if (Array.isArray(value)) {
      const items: string[] = [];
      for (let index = 0; index < value.length; index++) {
        items.push(stringifyArrayItem(value, value[index], index, path, seen));
      }
      return `[${items.join(",")}]`;
    }

    if (!isPlainObject(value)) {
      throw new TypeError(`${path} must be a plain JSON object, array, or primitive`);
    }

    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stringifyJsonValue(record[key], `${path}.${key}`, seen)}`)
      .join(",")}}`;
  } finally {
    seen.delete(value);
  }
}

function stringifyArrayItem(array: unknown[], item: unknown, index: number, path: string, seen: Set<object>): string {
  if (!Object.hasOwn(array, index)) throw new TypeError(`${path}[${index}] is a sparse array slot`);
  return stringifyJsonValue(item, `${path}[${index}]`, seen);
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || Object.prototype.toString.call(value) === "[object Object]";
}
