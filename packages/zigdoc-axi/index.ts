import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { okText } from "@oneopane/shared/axi";
import { formatZigdocResult, runZigdocImports, runZigdocQuery, type ZigdocImportsParams, type ZigdocQueryParams } from "@oneopane/shared/zigdoc-axi";
import { Type } from "typebox";

type ToolCtx = { cwd?: string } | undefined;
type QueryParams = Omit<ZigdocQueryParams, "root">;
type ImportsParams = Omit<ZigdocImportsParams, "root">;

const SafePath = Type.Optional(Type.String({ description: "Safe relative Zig project path. Absolute paths, ~, and .. are rejected." }));
const MaxChars = Type.Optional(Type.Number());
const Full = Type.Optional(Type.Boolean());

function rootFrom(ctx: ToolCtx): string { return ctx?.cwd ?? process.cwd(); }
function quote(value: string): string { return value.replaceAll('"', '\\"'); }

export default function registerZigdocAxi(pi: ExtensionAPI) {
  pi.registerTool({
    name: "zigdoc_query",
    label: "Zigdoc AXI: Query",
    description: "Bounded read-only zigdoc lookup for Zig standard-library and build.zig imported symbols.",
    promptSnippet: "Use zigdoc_query for Zig symbol documentation instead of shelling out to zigdoc directly.",
    promptGuidelines: [
      "Read-only Zig documentation lookup tool.",
      "Use safe relative project paths only; no absolute paths, ~, or .. segments.",
      "Pass a single symbol such as std.ArrayList or vaxis.Window, not a shell string.",
      "Use maxChars/full for output control.",
    ],
    parameters: Type.Object({ symbol: Type.String(), path: SafePath, maxChars: MaxChars, full: Full, timeoutMs: Type.Optional(Type.Number()) }),
    execute: async (_id: string, p: QueryParams, _signal, _onUpdate, ctx) => {
      const result = runZigdocQuery({ root: rootFrom(ctx), ...p });
      const next = [`zigdoc_imports({path:"${quote(result.scope === "." ? "" : result.scope)}"})`].filter((s) => !s.includes('path:""'));
      return okText(formatZigdocResult(result, next), { ...result });
    },
  });

  pi.registerTool({
    name: "zigdoc_imports",
    label: "Zigdoc AXI: Imports",
    description: "Bounded read-only zigdoc --dump-imports for a Zig project containing build.zig.",
    promptSnippet: "Use zigdoc_imports to inspect modules available to zigdoc from build.zig.",
    promptGuidelines: [
      "Read-only Zig import/module discovery tool.",
      "Use safe relative project paths only; the path should contain build.zig.",
      "Use maxChars/full for output control.",
    ],
    parameters: Type.Object({ path: SafePath, maxChars: MaxChars, full: Full, timeoutMs: Type.Optional(Type.Number()) }),
    execute: async (_id: string, p: ImportsParams, _signal, _onUpdate, ctx) => {
      const result = runZigdocImports({ root: rootFrom(ctx), ...p });
      return okText(formatZigdocResult(result), { ...result });
    },
  });
}
