import { auditRunService, auditSessionService, reportOperationsService, runEvidenceService, validateSchemaService, type ServiceContext } from "../services";
import { searchSessions, sessionExcerpt } from "../session-search";
import { queryStructuredArtifact, readStructuredReferences, validateStructuredArtifact } from "../structuredRefs";
import { compactArtifactsText, normalizeArtifactsContract } from "./contracts";
import type { PamArtifactsParams, PamFacadeToolResult } from "./types";

function issueResult(code: string, message: string): { ok: false; issues: Array<{ severity: "error"; code: string; message: string }> } {
  return { ok: false, issues: [{ severity: "error", code, message }] };
}

export async function pamArtifactsFacadeService(ctx: ServiceContext, params: PamArtifactsParams & { query?: string; root?: string; aroundLine?: number; contextLines?: number }): Promise<PamFacadeToolResult> {
  let result: any;
  switch (params.action as string) {
    case "read-ref": result = params.ref === undefined && params.refs === undefined ? { reads: [], ...issueResult("missing-ref", "read-ref requires ref or refs.") } : await readStructuredReferences({ ref: params.ref, refs: params.refs, cwd: params.cwd, maxBytesPerRef: params.maxBytes }); break;
    case "validate-ref": result = params.artifact === undefined && params.ref === undefined && params.refs === undefined ? issueResult("missing-artifact", "validate-ref requires artifact, ref, or refs.") : await validateStructuredArtifact({ artifact: params.artifact ?? params.ref ?? params.refs, cwd: params.cwd }); break;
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
    case "session-search" as any: result = !params.query ? issueResult("missing-query", "session-search requires query.") : await searchSessions({ query: params.query, root: params.root, limit: 10 } as any); break;
    case "session-excerpt" as any: result = !params.path ? issueResult("missing-path", "session-excerpt requires path.") : params.aroundLine === undefined ? issueResult("missing-around-line", "session-excerpt requires aroundLine.") : await sessionExcerpt({ path: params.path, aroundLine: params.aroundLine, contextLines: params.contextLines, maxBytes: params.maxBytes } as any); break;
    case "run-evidence" as any: result = await runEvidenceService(ctx, { runId: params.runId, programRunId: (params as any).programRunId, invocationId: (params as any).invocationId, taskId: (params as any).taskId, backgroundId: (params as any).backgroundId, limit: params.maxBytes }); break;
    default: throw new Error(`Unsupported pam_artifacts action: ${params.action}`);
  }
  const details = normalizeArtifactsContract(params.action, result);
  return { content: [{ type: "text", text: compactArtifactsText(details) }], details };
}
