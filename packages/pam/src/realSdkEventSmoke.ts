#!/usr/bin/env bun
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "./store";
import { callAgentService, serviceContext } from "./services";

if (process.env.PAM_REAL_SDK_EVENT_SMOKE !== "1") {
  console.error("Refusing to run real SDK event smoke without PAM_REAL_SDK_EVENT_SMOKE=1 (operator-approved model/session call required).");
  process.exit(64);
}
if (process.env.PAM_FAKE_SDK_DISPATCH === "1") {
  console.error("Unset PAM_FAKE_SDK_DISPATCH for real SDK event smoke.");
  process.exit(64);
}

const storeRoot = process.env.PAM_STORE_DIR ?? join(await mkdtemp(join(tmpdir(), "pam-real-sdk-smoke-")), "pam");
const store = new MeshStore(storeRoot, process.cwd());
const result = await callAgentService(serviceContext(store), {
  agent: process.env.PAM_REAL_SDK_AGENT ?? "worker",
  task: process.env.PAM_REAL_SDK_PROMPT ?? "Reply with exactly: PAM_REAL_SDK_EVENT_SMOKE",
  timeoutMs: Number(process.env.PAM_REAL_SDK_TIMEOUT_MS ?? "120000"),
  target: "new"
});

console.log(JSON.stringify({
  ok: result.status === "succeeded",
  store: store.dir,
  status: result.status,
  backend: result.backend,
  runId: result.runId,
  taskId: result.taskId,
  invocationId: result.invocationId,
  session: result.session,
  finalResponsePresent: Boolean(result.finalResponse),
  finalResponsePreview: result.finalResponse?.slice(0, 200),
  activityCount: result.activities?.length ?? 0,
  activityTypes: [...new Set((result.activities ?? []).map((a: any) => a?.type ?? a?.messageType ?? "unknown"))],
  usagePresent: Boolean(result.usage),
  reportPath: result.reportPath,
  evidenceRefs: result.evidenceRefs
}, null, 2));
