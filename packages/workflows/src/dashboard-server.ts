import http from "node:http";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { workflowRunRegistry, type WorkflowRunRecord } from "./run-registry.js";

export interface WorkflowDashboardServer {
  url: string;
  port: number;
  token: string;
  open(): void;
  close(): Promise<void>;
}

const DEFAULT_IDLE_SHUTDOWN_MS = 10 * 60 * 1000;

let active: WorkflowDashboardServer | undefined;
let activePromise: Promise<WorkflowDashboardServer> | undefined;
let idleShutdownTimer: ReturnType<typeof setTimeout> | undefined;
let eventClientCount = 0;

export async function ensureWorkflowDashboardServer(): Promise<WorkflowDashboardServer> {
  cancelWorkflowDashboardIdleShutdown();
  if (active) return active;
  if (activePromise) return activePromise;
  activePromise = startWorkflowDashboardServer();
  try {
    active = await activePromise;
    return active;
  } finally {
    activePromise = undefined;
  }
}

export function maybeOpenWorkflowDashboard(server: WorkflowDashboardServer): void {
  if (process.env.PI_WORKFLOW_DASHBOARD_AUTO_OPEN === "1" || process.env.PI_WORKFLOW_DASHBOARD_AUTO_OPEN === "true") server.open();
}

export function scheduleWorkflowDashboardIdleShutdown(idleMs = idleShutdownMs()): void {
  cancelWorkflowDashboardIdleShutdown();
  if (!active || workflowRunRegistry.activeCount() > 0 || eventClientCount > 0) return;
  idleShutdownTimer = setTimeout(() => {
    idleShutdownTimer = undefined;
    if (!active || workflowRunRegistry.activeCount() > 0 || eventClientCount > 0) return;
    void active.close().catch(() => undefined);
  }, Math.max(0, idleMs));
}

export function cancelWorkflowDashboardIdleShutdown(): void {
  if (!idleShutdownTimer) return;
  clearTimeout(idleShutdownTimer);
  idleShutdownTimer = undefined;
}

function idleShutdownMs(): number {
  const raw = process.env.PI_WORKFLOW_DASHBOARD_IDLE_MS;
  if (!raw) return DEFAULT_IDLE_SHUTDOWN_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_IDLE_SHUTDOWN_MS;
}

async function startWorkflowDashboardServer(): Promise<WorkflowDashboardServer> {
  const token = randomToken();
  const server = http.createServer((req, res) => handleRequest(req, res, token));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not start workflow dashboard server");
  const url = `http://127.0.0.1:${address.port}/workflows?token=${encodeURIComponent(token)}`;
  const dashboard: WorkflowDashboardServer = {
    url,
    port: address.port,
    token,
    open() {
      if (process.platform === "darwin") execFile("open", [url], () => undefined);
    },
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => {
          if (error) return reject(error);
          if (active === dashboard) active = undefined;
          cancelWorkflowDashboardIdleShutdown();
          resolve();
        }),
      ),
  };
  return dashboard;
}

function handleRequest(req: http.IncomingMessage, res: http.ServerResponse, token: string): void {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (url.searchParams.get("token") !== token) return json(res, 403, { error: "forbidden" });
  if (url.pathname === "/" || url.pathname === "/workflows") return html(res, dashboardHtml(token));
  if (url.pathname === "/api/runs") return json(res, 200, { runs: workflowRunRegistry.list().map(sanitizeRun) });
  if (url.pathname.startsWith("/api/runs/")) {
    const runId = decodeURIComponent(url.pathname.slice("/api/runs/".length));
    const run = workflowRunRegistry.get(runId);
    return run ? json(res, 200, { run: sanitizeRun(run) }) : json(res, 404, { error: "not_found" });
  }
  if (url.pathname === "/api/events") return events(req, res, token);
  return json(res, 404, { error: "not_found" });
}

function events(req: http.IncomingMessage, res: http.ServerResponse, _token: string): void {
  eventClientCount++;
  cancelWorkflowDashboardIdleShutdown();
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
  });
  const send = (name: string, data: unknown) => {
    res.write(`event: ${name}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };
  send("snapshot", { runs: workflowRunRegistry.list().map(sanitizeRun) });
  const unsubscribe = workflowRunRegistry.subscribe(event => send(event.type, { run: sanitizeRun(event.run) }));
  req.on("close", () => {
    unsubscribe();
    eventClientCount = Math.max(0, eventClientCount - 1);
    scheduleWorkflowDashboardIdleShutdown();
  });
}

function sanitizeRun(run: WorkflowRunRecord): WorkflowRunRecord {
  const sanitized = truncateLargeValues(run) as WorkflowRunRecord;
  sanitized.snapshot = {
    ...sanitized.snapshot,
    logs: (sanitized.snapshot.logs ?? []).slice(-50),
    result: sanitized.snapshot.result === undefined ? undefined : previewValue(sanitized.snapshot.result),
    agents: (sanitized.snapshot.agents ?? []).map((agent) => ({
      ...agent,
      prompt: agent.prompt ? previewText(agent.prompt, 500) : "",
      result: agent.result === undefined ? undefined : previewValue(agent.result),
    })),
  };
  return sanitized;
}

function previewValue(value: unknown): unknown {
  if (typeof value === "string") return previewText(value, 1000);
  return truncateLargeValues(value, 3);
}

function previewText(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}… [preview truncated]` : value;
}

function truncateLargeValues(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.length > 20000 ? `${value.slice(0, 20000)}… [truncated]` : value;
  if (value == null || typeof value !== "object") return value;
  if (depth > 8) return "[max depth]";
  if (Array.isArray(value)) return value.slice(0, 200).map(item => truncateLargeValues(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) out[key] = truncateLargeValues(item, depth + 1);
  return out;
}

function html(res: http.ServerResponse, body: string): void {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
  res.end(body);
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" });
  res.end(JSON.stringify(body));
}

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

function dashboardHtml(token: string): string {
  const page = String.raw`<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pi Workflow Dashboard</title>
<style>
:root{color-scheme:dark light;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif}body{margin:0;background:#111;color:#eee}.app{display:grid;grid-template-columns:320px 1fr;min-height:100vh}.sidebar{border-right:1px solid #333;padding:16px;overflow:auto}.main{padding:16px;overflow:auto}.run{padding:10px;border:1px solid #333;border-radius:10px;margin:8px 0;cursor:pointer}.run.active{border-color:#7aa2ff;background:#1d2740}.muted{color:#999}.pill{display:inline-block;padding:2px 7px;border-radius:999px;background:#333;font-size:12px}.bad{color:#ff8d8d}.runstatus{float:right}.phase,.loop{border:1px solid #333;border-radius:12px;padding:12px;margin:12px 0}.agent,.action{padding:8px;border-top:1px solid #2b2b2b;cursor:pointer}.agent:hover,.action:hover{background:#1b1b1b}pre{white-space:pre-wrap;word-break:break-word;background:#080808;border:1px solid #333;border-radius:10px;padding:12px;max-height:380px;overflow:auto}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:900px){.app{grid-template-columns:1fr}.sidebar{border-right:0;border-bottom:1px solid #333}.grid{grid-template-columns:1fr}}</style>
</head><body><div class="app"><aside class="sidebar"><h2>Workflows</h2><div id="conn" class="muted">connecting…</div><div id="runs" class="muted">Waiting for runs…</div></aside><main class="main"><div id="detail"><h1>Pi Workflow Dashboard</h1><p class="muted">Read-only live workflow monitor.</p></div></main></div>
<script>
const token=__TOKEN__; let runs=[]; let selected=null; let selectedAgent=null; let selectedAction=null; let connection="connecting";
const icon=s=>({running:'●',done:'✓',completed:'✓',error:'✗',failed:'✗',aborted:'-',skipped:'-',cached:'↻',blocked:'!'}[s]||'○');
function esc(v){return String(v??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
function fmtMs(ms){if(!ms)return''; if(ms<1000)return ms+'ms'; return (ms/1000).toFixed(1)+'s'}
function setRuns(next){runs=next; if(!selected&&runs[0]) selected=runs[0].runId; render()}
function updateRun(run){const i=runs.findIndex(r=>r.runId===run.runId); if(i>=0) runs[i]=run; else runs.unshift(run); if(!selected) selected=run.runId; render()}
function render(){document.getElementById('conn').textContent='connection: '+connection; renderRuns(); renderDetail()}
function renderRuns(){document.getElementById('runs').innerHTML = runs.length? runs.map(r=>{const s=r.snapshot; return '<div class="run '+(r.runId===selected?'active':'')+'" onclick="selected=\''+r.runId+'\';selectedAgent=null;selectedAction=null;render()"><span class="runstatus">'+icon(r.status)+'</span><b>'+esc(s.name)+'</b><br><span class="muted">'+esc(r.status)+' · '+summary(s)+'</span></div>'}).join(''):'No workflow runs yet.'}
function summary(s){const loopActions=(s.loops||[]).reduce((n,l)=>n+(l.actions||[]).length,0); const bits=[]; if(s.agentCount) bits.push(s.doneCount+'/'+s.agentCount+' agents'); if(loopActions) bits.push(loopActions+' loop actions'); if(s.runningCount) bits.push(s.runningCount+' running'); if(s.errorCount) bits.push(s.errorCount+' errors'); return bits.join(' · ')||'no work yet'}
function renderDetail(){const r=runs.find(x=>x.runId===selected); const el=document.getElementById('detail'); if(!r){el.innerHTML='<h1>Pi Workflow Dashboard</h1><p class="muted">No selected workflow.</p>';return} const s=r.snapshot; if(!selectedAgent){const running=(s.agents||[]).find(a=>a.status==='running'); if(running) selectedAgent=running.id} const phases=[...new Set([...(s.phases||[]),...(s.currentPhase?[s.currentPhase]:[]),...(s.agents||[]).map(a=>a.phase).filter(Boolean)])]; const phaseHtml=phases.map(p=>{const agents=(s.agents||[]).filter(a=>a.phase===p); if(!agents.length&&s.currentPhase!==p)return''; return '<section class="phase"><h3>'+(s.currentPhase===p?'▶':'◆')+' '+esc(p)+' <span class="muted">'+agents.filter(a=>a.status==='done').length+'/'+agents.length+'</span></h3>'+agents.map(agentRow).join('')+'</section>'}).join(''); const un=(s.agents||[]).filter(a=>!a.phase); const loops=(s.loops||[]).map(l=>'<section class="loop"><h3>◆ Loop: '+esc(l.key)+' <span class="muted">rev '+l.revision+' · '+l.status+'</span></h3>'+(l.actions||[]).map(a=>'<div class="action" onclick="selectedAgent=null;selectedAction=\''+esc(l.key)+'/'+a.id+'\';render()">'+icon(a.status)+' '+esc(a.kind? a.kind+': '+a.key:a.key)+' <span class="muted">'+esc(a.mode||'')+' '+esc(a.status||'')+'</span>'+(a.error?'<br><span class="bad">'+esc(a.error)+'</span>':'')+'</div>').join('')+'</section>').join(''); el.innerHTML='<h1>'+esc(s.name)+' <span class="pill">'+esc(r.status)+'</span></h1><p class="muted">'+esc(s.description||'')+'<br>runId: '+esc(r.runId)+' · updated '+new Date(r.updatedAt).toLocaleTimeString()+'</p><div class="grid"><div><h2>Progress</h2>'+phaseHtml+(un.length?'<section class="phase"><h3>Unphased</h3>'+un.map(agentRow).join('')+'</section>':'')+loops+'</div><div>'+detailPanel(r)+'</div></div>'}
function agentRow(a){return '<div class="agent" onclick="selectedAgent='+a.id+';render()">#'+a.id+' '+icon(a.status)+' <b>'+esc(a.label)+'</b> <span class="muted">'+esc(a.status)+' '+(a.durationMs?'· '+fmtMs(a.durationMs):'')+'</span>'+(a.error?'<br><span class="bad">'+esc(a.error)+'</span>':'')+(a.resultPreview?'<br><span class="muted">'+esc(a.resultPreview)+'</span>':'')+'</div>'}
function detailPanel(r){const s=r.snapshot; const a=(s.agents||[]).find(x=>x.id===selectedAgent); const action=(s.loops||[]).flatMap(l=>(l.actions||[]).map(x=>({...x,loopKey:l.key}))).find(x=>x.loopKey+'/'+x.id===selectedAction); if(action)return '<h2>Loop action</h2><p><b>'+esc(action.kind? action.kind+': '+action.key:action.key)+'</b> <span class="pill">'+esc(action.status)+'</span></p><pre>'+esc(JSON.stringify(action,null,2))+'</pre>'; if(a){const events=(a.sessionEvents||[]).map(e=>{const label=e.toolName?e.type+': '+e.toolName:e.type; const body=e.resultPreview||e.argsPreview||e.text||''; return '['+new Date(e.at).toLocaleTimeString()+'] '+label+(e.isError?' ERROR':'')+(body?'\n  '+body:'')}).join('\n'); return '<h2>Agent #'+a.id+'</h2><p><b>'+esc(a.label)+'</b> <span class="pill">'+esc(a.status)+'</span></p><h3>Prompt</h3><pre>'+esc(a.prompt)+'</pre>'+(a.thinkingText?'<h3>Thinking</h3><pre>'+esc(a.thinkingText)+'</pre>':'')+'<h3>Live response</h3><pre>'+esc(a.sessionText||'No assistant text captured yet.')+'</pre><h3>Tool/activity events</h3><pre>'+esc(events||'No tool/activity events captured yet.')+'</pre><h3>Final response</h3><pre>'+esc(a.result!==undefined?JSON.stringify(a.result,null,2):(a.resultPreview||''))+'</pre>'} return '<h2>Details</h2><h3>Logs</h3><pre>'+esc((s.logs||[]).join('\n'))+'</pre><h3>Workflow result</h3><pre>'+esc(s.result!==undefined?JSON.stringify(s.result,null,2):'Not completed yet')+'</pre>'}
fetch('/api/runs?token='+encodeURIComponent(token)).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}).then(j=>setRuns(j.runs||[])).catch(e=>{connection='fetch failed: '+e.message;render()});
const es=new EventSource('/api/events?token='+encodeURIComponent(token)); es.onopen=()=>{connection='connected';render()}; es.onerror=()=>{connection='reconnecting';render()}; es.addEventListener('snapshot',e=>setRuns(JSON.parse(e.data).runs||[])); es.addEventListener('runs.updated',e=>updateRun(JSON.parse(e.data).run));
</script></body></html>`;
  return page.replace("__TOKEN__", JSON.stringify(token));
}
