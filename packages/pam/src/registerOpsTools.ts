import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { auditRunService, auditSessionService, linkArtifactService, readArtifactExcerptService, reportOperationsService, serviceContext, tailEventsService, validateSchemaService } from "./services";
import { searchSessions, sessionExcerpt } from "../../improvement-kit/src/evidence/sessionSearch";
import { queryStructuredArtifact, readStructuredReferences, validateStructuredArtifact } from "./structuredRefs";
import { store, withPamToolServiceContext } from "./registerSupport";
import { pamToolRenderers } from "./ui/renderers";
import { refreshPamCompletionCache } from "./ui/completions";

const COMPLETION_REFRESH_TOOLS = new Set(["pam_artifact"]);

export function registerOpsTools(pi: ExtensionAPI): void {
  const registerPamTool = (tool: any) => {
    const execute = typeof tool.execute === "function"
      ? async (...args: any[]) => withPamToolServiceContext(args[4], async () => {
        const result = await tool.execute(...args);
        if (COMPLETION_REFRESH_TOOLS.has(tool.name)) await refreshPamCompletionCache(serviceContext(store())).catch(() => undefined);
        return result;
      })
      : tool.execute;
    pi.registerTool({ ...pamToolRenderers({ name: tool.name, label: tool.label ?? tool.name }), ...tool, execute });
  };
  registerPamTool({ name: "pam_ref_read", label: "PAM Reference Read", description: "Read one or more structured FileReference objects with optional line ranges.", parameters: Type.Object({ ref: Type.Optional(Type.Any()), refs: Type.Optional(Type.Array(Type.Any())), cwd: Type.Optional(Type.String()), maxBytesPerRef: Type.Optional(Type.Number()) }), async execute(_id, params) { const result = await readStructuredReferences(params as any); return { content: [{ type: "text", text: result.reads.map(r => [`${r.ref.id ? `${r.ref.id} ` : ""}${r.ref.path}${r.startLine ? `:${r.startLine}-${r.endLine}` : ""}`, r.content ?? r.issues.map(i => i.message).join("; ")].join("\n")).join("\n\n") || "No references read." }], details: result }; }, promptSnippet: "Read structured FileReference objects, including bounded line ranges.", promptGuidelines: ["Use pam_ref_read when an artifact gives FileReference objects instead of retyping file paths."] });
  registerPamTool({ name: "pam_ref_validate", label: "PAM Reference Validate", description: "Validate structured artifact file references and ID cross-links.", parameters: Type.Object({ artifact: Type.Any(), cwd: Type.Optional(Type.String()), checkPaths: Type.Optional(Type.Boolean()), checkLinks: Type.Optional(Type.Boolean()) }), async execute(_id, params) { const result = await validateStructuredArtifact(params as any); return { content: [{ type: "text", text: result.ok ? `Structured artifact references valid (${result.references.length} refs, ${result.ids.length} ids).` : `Structured artifact reference validation failed:\n${result.issues.map(i => `${i.severity} ${i.code}${i.path ? ` ${i.path}` : ""}: ${i.message}`).join("\n")}` }], details: result }; }, promptSnippet: "Validate structured PAM artifact FileReference objects and ID links before handoff.", promptGuidelines: ["Use pam_ref_validate before handing a structured plan/review/validation artifact to another agent."] });
  registerPamTool({ name: "pam_artifact_query", label: "PAM Artifact Query", description: "Find records by stable ID inside a structured PAM artifact.", parameters: Type.Object({ artifact: Type.Any(), id: Type.String() }), async execute(_id, params) { const result = queryStructuredArtifact(params as any); return { content: [{ type: "text", text: result.found.length ? JSON.stringify(result.found, null, 2) : `No item found for id ${(params as any).id}` }], details: result }; }, promptSnippet: "Query requirements, decisions, plan steps, changes, gaps, fixes, or evidence by ID inside a structured artifact." });
  registerPamTool({
    name: "pam_session_search",
    label: "PAM Session Search",
    description: "Schema-aware bounded Pi session JSONL search for session-librarian evidence gathering. Parses known event fields, redacts snippets, and enforces root/file/byte bounds.",
    parameters: { type: "object", required: ["query"], properties: { query: { type: "string" }, root: { type: "string" }, since: { type: "string" }, until: { type: "string" }, limit: { type: "number" }, maxFiles: { type: "number" }, maxBytesPerFile: { type: "number" }, eventTypes: { type: "array", items: { type: "string" } }, roles: { type: "array", items: { type: "string" } }, toolNames: { type: "array", items: { type: "string" } }, cwdHint: { type: "string" } } } as any,
    async execute(_toolCallId, params) {
      const result = await searchSessions(params as any);
      const lines = result.results.map((m, i) => `${i + 1}. score=${m.score} coverage=${m.coverage} ${m.path}:${m.line}\n${[m.timestamp, m.eventType, m.role && `role=${m.role}`, m.toolName && `tool=${m.toolName}`, m.customType && `custom=${m.customType}`].filter(Boolean).join(" ")}\nterms=${m.matchedTerms.join(",")}\nL${m.line}: ${m.snippet}`);
      return { content: [{ type: "text", text: lines.length ? lines.join("\n\n") : "No matching session events found." }], details: result };
    },
    promptSnippet: "Schema-aware bounded Pi session JSONL search for session-librarian evidence gathering.",
    promptGuidelines: ["Use pam_session_search for bounded session search before pam_session_excerpt verification; include narrow query terms and bounds for sensitive session data."]
  });
  registerPamTool({
    name: "pam_session_excerpt",
    label: "PAM Session Excerpt",
    description: "Read a small redacted window around a line in an allowed Pi session JSONL file. Intended for the session-librarian agent.",
    parameters: Type.Object({ path: Type.String(), aroundLine: Type.Number(), contextLines: Type.Optional(Type.Number()), maxBytes: Type.Optional(Type.Number()) }),
    async execute(_toolCallId, params) {
      const result = await sessionExcerpt(params as any);
      return { content: [{ type: "text", text: result.snippets.length ? result.snippets.map((s: any) => `L${s.line}: ${s.snippet}`).join("\n") : "No excerpt available." }], details: result };
    },
    promptSnippet: "Read bounded, redacted line windows from Pi session JSONL files for evidence verification.",
    promptGuidelines: ["Use pam_session_excerpt only after a bounded session search identifies a promising session path and line number."]
  });
  registerPamTool({ name: "pam_audit", label: "PAM Audit", description: "Generate or inspect PAM audit artifacts.", parameters: Type.Object({ action: Type.Union([Type.Literal("session"), Type.Literal("run"), Type.Literal("report"), Type.Literal("tail")]), sessionPath: Type.Optional(Type.String()), runId: Type.Optional(Type.String()), outDir: Type.Optional(Type.String()), n: Type.Optional(Type.Number()) }), async execute(_id, params) { const svc = serviceContext(store()); const result = params.action === "session" ? await auditSessionService(svc, params.sessionPath ?? "", params.outDir) : params.action === "run" ? await auditRunService(svc, params.runId ?? "", params.outDir) : params.action === "report" ? await reportOperationsService(svc, { outDir: params.outDir }) : await tailEventsService(svc, params.n ?? 20); return { content: [{ type: "text", text: Array.isArray(result) ? JSON.stringify(result, null, 2) : `Audit artifact: ${(result as any).path ?? "created"}` }], details: result as any }; }, promptSnippet: "Generate PAM session/run/operations audit artifacts or tail durable events.", promptGuidelines: ["Use pam_audit when the user asks for PAM audit, durable event, or operational evidence."] });
  registerPamTool({ name: "pam_artifact", label: "PAM Artifact", description: "Link or safely read bounded excerpts from artifacts without raw sensitive payload persistence.", parameters: Type.Object({ action: Type.Union([Type.Literal("link"), Type.Literal("excerpt")]), path: Type.Optional(Type.String()), artifactId: Type.Optional(Type.String()), artifactType: Type.Optional(Type.String()), mimeType: Type.Optional(Type.String()), maxBytes: Type.Optional(Type.Number()), verifySha256: Type.Optional(Type.String()) }), async execute(_id, params) { if (params.action === "excerpt") { const result = await readArtifactExcerptService(serviceContext(store()), params as any); return { content: [{ type: "text", text: result.excerpt ?? `Artifact ${result.path} is ${result.policyDecision}; metadata only.` }], details: result }; } if (!params.path) throw new Error("path is required for artifact link"); const result = await linkArtifactService(serviceContext(store()), params as any); return { content: [{ type: "text", text: `Artifact linked: ${result.artifactId} ${result.policyDecision ?? "allowed"}` }], details: result }; }, promptSnippet: "Link artifact metadata or read bounded redacted excerpts safely into PAM.", promptGuidelines: ["Use pam_artifact to record artifact paths and hashes; do not paste raw sensitive artifact contents into prompts.", "Use action=excerpt with maxBytes for bounded reads and sha256 verification."] });
  registerPamTool({ name: "pam_schema_validate", label: "PAM Schema Validate", description: "Validate PAM JSON schemas/artifacts and Phase 4 versioned YAML/JSON orchestration documents.", parameters: Type.Object({ schemaPath: Type.Optional(Type.String()), artifactPath: Type.Optional(Type.String()), definition: Type.Optional(Type.String()) }), async execute(_id, params) { const result = await validateSchemaService(serviceContext(store()), params); return { content: [{ type: "text", text: result.ok ? `Schema validation passed: ${result.schemaPath}` : `Schema validation failed:\n${result.errors.join("\n")}` }], details: result }; }, promptSnippet: "Validate PAM schemas/artifacts and versioned YAML orchestration documents before handoff.", promptGuidelines: ["Use pam_schema_validate for PAM JSON artifacts and Phase 4 YAML/JSON orchestration validation."] });
}
