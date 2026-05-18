import { generateRunAudit, generateSessionAudit, evaluateDefaultGates } from "../audit";
import { writeOperationalReport } from "../reports";
import type { ServiceContext } from "./context";
export async function auditSessionService(ctx: ServiceContext, sessionPath: string, outDir?: string) { return generateSessionAudit(ctx.store, sessionPath, outDir); }
export async function auditRunService(ctx: ServiceContext, runId: string, outDir?: string) { return generateRunAudit(ctx.store, runId, outDir); }
export async function auditGatesService(audit: unknown) { return evaluateDefaultGates(audit); }
export async function reportOperationsService(ctx: ServiceContext, opts: { outDir?: string; since?: string; until?: string; budgetTokens?: number; budgetCost?: number }) { return writeOperationalReport(ctx.store, opts); }
