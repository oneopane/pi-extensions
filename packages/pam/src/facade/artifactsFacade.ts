import { auditRunService, auditSessionService, reportOperationsService, validateSchemaService, type ServiceContext } from "../services";
import { searchSessions, sessionExcerpt } from "../session-search";
import { queryStructuredArtifact, readStructuredReferences, validateStructuredArtifact } from "../structuredRefs";
import type { PamArtifactsParams, PamFacadeToolResult } from "./types";

function text(result: any): string {
  if (Array.isArray(result?.reads)) return result.reads.map((r: any) => `${r.ref.path}${r.startLine ? `:${r.startLine}-${r.endLine}` : ""}\n${r.content ?? r.issues.map((i: any) => i.message).join("; ")}`).join("\n\n") || "No references read.";
  if (Array.isArray(result?.found)) return result.found.length ? `Found ${result.found.length} artifact item(s) for id '${result.id}'.` : `No artifact item found for id '${result.id}'.`;
  if (typeof result?.ok === "boolean") return result.ok ? "Validation passed." : `Validation failed: ${(result.errors ?? result.issues ?? []).map((i: any) => i.message ?? i).join("; ")}`;
  if (result?.path) return `Artifact: ${result.path}`;
  if (Array.isArray(result?.results)) return result.results.length ? result.results.map((m: any, i: number) => `${i + 1}. ${m.path}:${m.line} score=${m.score}\n${m.snippet}`).join("\n\n") : "No matching session events found.";
  if (Array.isArray(result?.snippets)) return result.snippets.length ? result.snippets.map((s: any) => `L${s.line}: ${s.snippet}`).join("\n") : "No excerpt available.";
  return JSON.stringify(result, null, 2);
}

export async function pamArtifactsFacadeService(ctx: ServiceContext, params: PamArtifactsParams & { query?: string; root?: string; aroundLine?: number; contextLines?: number }): Promise<PamFacadeToolResult> {
  let result: any;
  switch (params.action as string) {
    case "read-ref": result = await readStructuredReferences({ ref: params.ref, refs: params.refs, cwd: params.cwd, maxBytesPerRef: params.maxBytes }); break;
    case "validate-ref": result = await validateStructuredArtifact({ artifact: params.artifact ?? params.ref ?? params.refs, cwd: params.cwd }); break;
    case "query-artifact": {
      if (!params.id) result = { ok: false, id: params.id, found: [], issues: [{ severity: "error", code: "missing-id", message: "query-artifact requires id." }] };
      else if (params.artifact === undefined) result = { ok: false, id: params.id, found: [], issues: [{ severity: "error", code: "missing-artifact", message: "query-artifact requires artifact." }] };
      else {
        const query = queryStructuredArtifact({ artifact: params.artifact, id: params.id });
        result = { ok: query.found.length > 0, id: params.id, found: query.found, issues: query.found.length ? [] : [{ severity: "warning", code: "id-not-found", id: params.id, message: `Artifact id not found: ${params.id}` }] };
      }
      break;
    }
    case "audit": result = params.runId ? await auditRunService(ctx, params.runId, params.outDir) : params.sessionPath ? await auditSessionService(ctx, params.sessionPath, params.outDir) : await reportOperationsService(ctx, { outDir: params.outDir }); break;
    case "schema":
    case "schema-validate" as any: result = await validateSchemaService(ctx, { schemaPath: params.schemaPath, artifactPath: params.artifactPath ?? params.path, definition: params.definition }); break;
    case "session-search" as any: result = await searchSessions({ query: params.query ?? "", root: params.root, limit: 10 } as any); break;
    case "session-excerpt" as any: result = await sessionExcerpt({ path: params.path ?? "", aroundLine: params.aroundLine ?? 1, contextLines: params.contextLines, maxBytes: params.maxBytes } as any); break;
    default: throw new Error(`Unsupported pam_artifacts action: ${params.action}`);
  }
  return { content: [{ type: "text", text: text(result) }], details: result };
}
