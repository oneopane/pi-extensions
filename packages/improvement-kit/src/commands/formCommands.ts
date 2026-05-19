import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import type { ImprovementKitApi } from "@oneopane/shared/improvement";
import { commandParts, value } from "./args";
import { notify } from "../ui/notify";
import { formatIssues, formatJson } from "@oneopane/shared/forms";

export function registerFormCommands(pi: ExtensionAPI, kit: ImprovementKitApi): void {
  pi.registerCommand("form", {
    description: "Inspect and collect Zod-driven forms",
    handler: async (rawArgs: unknown, ctx: unknown) => {
      const args = commandParts(rawArgs);
      const action = args.shift();
      try {
        switch (action) {
          case "skeleton": return handleSkeleton(ctx, kit, args);
          case "collect": return handleCollect(ctx, kit, args);
          case "validate": return handleValidate(ctx, kit, args);
          default: return notify(ctx, "Usage: /form skeleton --schema path-to-ts-module | /form collect --schema path-to-ts-module | /form validate --schema path-to-ts-module --input path-or-json", "info");
        }
      } catch (error) {
        notify(ctx, error instanceof Error ? error.message : String(error), "error");
      }
    }
  } as any);
}

async function handleSkeleton(ctx: unknown, kit: ImprovementKitApi, args: string[]): Promise<void> {
  const schema = await readSchema(args);
  notify(ctx, formatJson(kit.forms.skeleton(schema)));
}

async function handleCollect(ctx: unknown, kit: ImprovementKitApi, args: string[]): Promise<void> {
  const schema = await readSchema(args);
  const result = await kit.forms.collect(ctx, { title: value(args, "title", "Collect form input"), schema, mode: (value(args, "mode") as any) ?? "auto", returnSkeletonWithoutUi: value(args, "no-skeleton") ? false : undefined });
  if (result.status === "submitted") notify(ctx, formatJson(result.value), "success");
  else if (result.status === "invalid") notify(ctx, formatIssues(result.issues), "error");
  else notify(ctx, "Form collection cancelled.", "warning");
}

async function handleValidate(ctx: unknown, kit: ImprovementKitApi, args: string[]): Promise<void> {
  const schema = await readSchema(args);
  const input = await readInput(args);
  const result = kit.forms.validate(schema, input);
  if (result.ok) notify(ctx, "Input is valid.", "success");
  else notify(ctx, formatIssues(result.issues), "error");
}

async function readSchema(args: string[]): Promise<unknown> {
  const schemaPath = value(args, "schema");
  if (!schemaPath) throw new Error("--schema path to a TypeScript module exporting a Zod schema is required");
  const absolute = resolve(stripAt(schemaPath));
  const mod = await import(`${pathToFileURL(absolute).href}?formSchema=${Date.now()}`);
  const schema = mod.default ?? mod.schema ?? mod.Schema;
  if (!schema || typeof schema !== "object" || typeof schema.safeParse !== "function") throw new Error(`${schemaPath}: expected default export, schema, or Schema to be a Zod schema`);
  return schema;
}

async function readInput(args: string[]): Promise<unknown> {
  const raw = value(args, "input");
  if (!raw) throw new Error("--input path-or-json is required");
  const cleaned = stripAt(raw);
  if (cleaned.trim().startsWith("{") || cleaned.trim().startsWith("[")) return JSON.parse(cleaned);
  const { readFile } = await import("node:fs/promises");
  return JSON.parse(await readFile(resolve(cleaned), "utf8"));
}

function stripAt(path: string): string {
  return path.replace(/^@/, "");
}
