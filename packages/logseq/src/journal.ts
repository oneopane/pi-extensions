import { join } from "node:path";
import type { ResolvedGraph } from "./types";

export function journalFileName(date?: string | Date): string {
  const value = date ?? new Date();
  const parsed = typeof value === "string" ? parseIsoDate(value) : value;
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}_${month}_${day}.md`;
}

export function journalPath(graph: ResolvedGraph, date?: string | Date): string {
  return join(graph.journalsDir, journalFileName(date));
}

export function parseIsoDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    throw new Error("Journal date must use YYYY-MM-DD format.");
  }
  const [yearText, monthText, dayText] = value.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new Error(`Invalid journal date: ${value}`);
  }
  return date;
}
