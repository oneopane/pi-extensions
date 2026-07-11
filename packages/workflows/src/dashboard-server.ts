import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import http from "node:http";
import { type WorkflowRunRecord, workflowRunRegistry } from "./run-registry.js";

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
  if (process.env.PI_WORKFLOW_DASHBOARD_AUTO_OPEN === "1" || process.env.PI_WORKFLOW_DASHBOARD_AUTO_OPEN === "true")
    server.open();
}

export function scheduleWorkflowDashboardIdleShutdown(idleMs = idleShutdownMs()): void {
  cancelWorkflowDashboardIdleShutdown();
  if (!active || workflowRunRegistry.activeCount() > 0 || eventClientCount > 0) return;
  idleShutdownTimer = setTimeout(
    () => {
      idleShutdownTimer = undefined;
      if (!active || workflowRunRegistry.activeCount() > 0 || eventClientCount > 0) return;
      void active.close().catch(() => undefined);
    },
    Math.max(0, idleMs),
  );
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
  if (url.searchParams.get("token") !== token) {
    json(res, 403, { error: "forbidden" });
    return;
  }
  if (url.pathname === "/" || url.pathname === "/workflows") {
    html(res, dashboardHtml(token));
    return;
  }
  if (url.pathname === "/api/runs") {
    json(res, 200, { runs: workflowRunRegistry.list().map(sanitizeRun) });
    return;
  }
  if (url.pathname.startsWith("/api/runs/")) {
    const runId = decodeURIComponent(url.pathname.slice("/api/runs/".length));
    const run = workflowRunRegistry.get(runId);
    if (run) json(res, 200, { run: sanitizeRun(run) });
    else json(res, 404, { error: "not_found" });
    return;
  }
  if (url.pathname === "/api/events") {
    events(req, res, token);
    return;
  }
  json(res, 404, { error: "not_found" });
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
  const unsubscribe = workflowRunRegistry.subscribe((event) => send(event.type, { run: sanitizeRun(event.run) }));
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
    agents: (sanitized.snapshot.agents ?? []).map((rawAgent) => {
      const { thinkingText: _hiddenThinking, ...agent } = rawAgent as typeof rawAgent & { thinkingText?: string };
      return {
        ...agent,
        prompt: agent.prompt ? previewText(agent.prompt, 500) : "",
        result: agent.result === undefined ? undefined : previewValue(agent.result),
      };
    }),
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
  if (Array.isArray(value)) return value.slice(0, 200).map((item) => truncateLargeValues(item, depth + 1));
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
:root{color-scheme:dark light;font-family:Inter,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;--bg:#0b1020;--panel:#11182b;--panel2:#0f172a;--line:#26324a;--text:#e5e7eb;--muted:#94a3b8;--accent:#7aa2ff;--good:#86efac;--bad:#fca5a5;--warn:#fde68a}*{box-sizing:border-box}body{margin:0;background:linear-gradient(135deg,#070b14,#111827);color:var(--text)}.app{display:grid;grid-template-columns:340px 1fr;min-height:100vh}.sidebar{border-right:1px solid var(--line);padding:18px;overflow:auto;background:rgba(15,23,42,.8);backdrop-filter:blur(10px)}.main{padding:20px;overflow:auto}.run{padding:12px;border:1px solid var(--line);border-radius:14px;margin:10px 0;cursor:pointer;background:rgba(17,24,39,.7);transition:.12s}.run:hover,.agent:hover,.action:hover{background:#172033}.run.active{border-color:var(--accent);background:#1d2740;box-shadow:0 0 0 1px rgba(122,162,255,.25)}.muted{color:var(--muted)}.pill{display:inline-block;padding:3px 8px;border-radius:999px;background:#253047;font-size:12px;color:#cbd5e1}.bad{color:var(--bad)}.runstatus{float:right}.phase,.loop,.card{border:1px solid var(--line);border-radius:16px;padding:14px;margin:14px 0;background:rgba(15,23,42,.72)}.agent,.action{padding:10px;border-top:1px solid rgba(38,50,74,.8);cursor:pointer;border-radius:10px}.agent.selected{background:#1d2740}.agent-title{display:flex;gap:8px;align-items:center;justify-content:space-between}.agent-preview{margin-top:6px;line-height:1.35}.chat{display:flex;flex-direction:column;gap:12px}.bubble{border:1px solid var(--line);border-radius:16px;padding:12px 14px;line-height:1.5;white-space:pre-wrap;word-break:break-word}.bubble.user{background:#172033;border-top-left-radius:4px}.bubble.assistant{background:#10251b;border-color:#1f5138;border-top-right-radius:4px}.bubble.thinking{background:#261f12;border-color:#5c4520;color:#f8e8bc}.activity-list{display:flex;flex-direction:column;gap:8px}.activity{border:1px solid var(--line);border-radius:12px;padding:10px;background:#0b1220}.activity.err{border-color:#7f1d1d;background:#231113}.activity-head{display:flex;justify-content:space-between;gap:12px;color:#cbd5e1}.activity-body{margin-top:6px;color:var(--muted);white-space:pre-wrap;word-break:break-word;max-height:180px;overflow:auto}.tool-section{margin-top:8px}.tool-section summary{cursor:pointer;color:#cbd5e1;font-weight:600}.tool-kv{display:grid;grid-template-columns:max-content 1fr;gap:4px 10px;margin-top:6px;color:var(--muted)}.tool-kv b{color:#cbd5e1}.tool-text{margin-top:6px;background:#060a12;border:1px solid var(--line);border-radius:10px;padding:10px;white-space:pre-wrap;word-break:break-word;max-height:260px;overflow:auto}pre{white-space:pre-wrap;word-break:break-word;background:#060a12;border:1px solid var(--line);border-radius:12px;padding:12px;max-height:380px;overflow:auto}.grid{display:grid;grid-template-columns:minmax(320px,1fr) minmax(420px,1.2fr);gap:16px}h1,h2,h3{letter-spacing:-.02em}h3{margin-bottom:8px}@media(max-width:1000px){.app{grid-template-columns:1fr}.sidebar{border-right:0;border-bottom:1px solid var(--line)}.grid{grid-template-columns:1fr}}</style>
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
function executionMeta(e){if(!e)return''; const actual=e.effective?'actual: '+JSON.stringify({model:e.effective.model,thinkingLevel:e.effective.thinkingLevel,tools:e.effective.tools}):'actual: unresolved'; const failure=e.failure?'failure: '+e.failure.stage+'/'+(e.failure.code||'error')+' '+e.failure.message:''; return ['requested: '+JSON.stringify(e.requested||{}),'selected: '+JSON.stringify(e.selected),actual,'policy: '+e.toolPolicy,'fingerprint: '+e.toolEnvironmentFingerprint,failure].filter(Boolean).join(' · ')}
function agentMeta(a){return [executionMeta(a.execution),a.cwd?'cwd: '+a.cwd:''].filter(Boolean).join(' · ')}
function agentRow(a){const meta=agentMeta(a); return '<div class="agent '+(a.id===selectedAgent?'selected':'')+'" onclick="selectedAgent='+a.id+';selectedAction=null;render()"><div class="agent-title"><span>#'+a.id+' '+icon(a.status)+' <b>'+esc(a.label)+'</b></span><span class="pill">'+esc(a.status)+' '+(a.durationMs?'· '+fmtMs(a.durationMs):'')+'</span></div>'+(meta?'<div class="muted agent-preview">'+esc(meta)+'</div>':'')+(a.error?'<div class="bad agent-preview">'+esc(a.error)+'</div>':'')+(a.sessionText?'<div class="muted agent-preview">'+esc(a.sessionText.slice(-160))+'</div>':a.resultPreview?'<div class="muted agent-preview">'+esc(a.resultPreview)+'</div>':'')+'</div>'}
function parsePreview(v){if(!v)return undefined; try{return JSON.parse(v)}catch{return undefined}}
function compactJson(v){try{return JSON.stringify(v,null,2)}catch{return String(v)}}
function renderKv(obj){const entries=Object.entries(obj||{}).filter(([_,v])=>typeof v!=='object'||v===null); if(!entries.length)return ''; return '<div class="tool-kv">'+entries.map(([k,v])=>'<b>'+esc(k)+'</b><span>'+esc(typeof v==='string'?v:compactJson(v))+'</span>').join('')+'</div>'}
function renderToolPreview(title,raw,open){if(!raw)return ''; const parsed=parsePreview(raw); if(parsed&&Array.isArray(parsed.content)&&parsed.content[0]&&parsed.content[0].type==='text'){return '<details class="tool-section" '+(open?'open':'')+'><summary>'+title+' · text</summary><div class="tool-text">'+esc(parsed.content[0].text)+'</div></details>'} if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed)){const kv=renderKv(parsed); const rest=compactJson(parsed); return '<details class="tool-section" '+(open?'open':'')+'><summary>'+title+'</summary>'+kv+'<div class="tool-text">'+esc(rest)+'</div></details>'} return '<details class="tool-section" '+(open?'open':'')+'><summary>'+title+'</summary><div class="tool-text">'+esc(raw)+'</div></details>'}
function toolCards(active,completed){const tools=[...(active||[]),...(completed||[])]; if(!tools.length)return '<div class="muted">No tool activity captured yet.</div>'; return '<div class="activity-list">'+tools.map(t=>{const args=parsePreview(t.argsPreview); const subtitle=args&&args.path?' <span class="muted">'+esc(args.path)+'</span>':''; const body=renderToolPreview('Arguments',t.argsPreview,false)+renderToolPreview('Result',t.resultPreview,true); return '<div class="activity '+(t.isError?'err':'')+'"><div class="activity-head"><b>'+icon(t.status)+' '+esc(t.toolName)+subtitle+'</b><span>'+esc(t.status)+' · '+new Date(t.updatedAt||t.startedAt).toLocaleTimeString()+'</span></div>'+body+'</div>'}).join('')+'</div>'}
function noticeCards(notices){if(!notices||!notices.length)return ''; return '<div><h3>Notices</h3><div class="activity-list">'+notices.slice(-12).map(n=>'<div class="activity"><div class="activity-head"><b>'+esc(n.type)+'</b><span>'+new Date(n.at).toLocaleTimeString()+'</span></div>'+(n.text?'<div class="activity-body">'+esc(n.text)+'</div>':'')+'</div>').join('')+'</div></div>'}
function detailPanel(r){const s=r.snapshot; const a=(s.agents||[]).find(x=>x.id===selectedAgent); const action=(s.loops||[]).flatMap(l=>(l.actions||[]).map(x=>({...x,loopKey:l.key}))).find(x=>x.loopKey+'/'+x.id===selectedAction); if(action)return '<div class="card"><h2>Loop action</h2><p><b>'+esc(action.kind? action.kind+': '+action.key:action.key)+'</b> <span class="pill">'+esc(action.status)+'</span></p><pre>'+esc(JSON.stringify(action,null,2))+'</pre></div>'; if(a){return '<div class="card"><h2>Agent #'+a.id+' · '+esc(a.label)+' <span class="pill">'+esc(a.status)+'</span></h2>'+(agentMeta(a)?'<p class="muted">'+esc(agentMeta(a))+'</p>':'')+'<div class="chat"><div><h3>Prompt</h3><div class="bubble user">'+esc(a.prompt)+'</div></div>'+'<div><h3>Live response</h3><div class="bubble assistant">'+esc(a.sessionText||'No assistant response yet; the subagent may still be thinking or using tools.')+'</div></div><div><h3>Tools</h3>'+toolCards(a.activeTools,a.completedTools)+'</div>'+noticeCards(a.notices)+'<div><h3>Final response</h3><pre>'+esc(a.result!==undefined?JSON.stringify(a.result,null,2):(a.resultPreview||''))+'</pre></div></div></div>'} return '<div class="card"><h2>Details</h2><h3>Logs</h3><pre>'+esc((s.logs||[]).join('\n'))+'</pre><h3>Final response to parent agent</h3><pre>'+esc(s.finalResponse||'Not completed yet')+'</pre><h3>Workflow result</h3><pre>'+esc(s.result!==undefined?JSON.stringify(s.result,null,2):'Not completed yet')+'</pre></div>'}
fetch('/api/runs?token='+encodeURIComponent(token)).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}).then(j=>setRuns(j.runs||[])).catch(e=>{connection='fetch failed: '+e.message;render()});
const es=new EventSource('/api/events?token='+encodeURIComponent(token)); es.onopen=()=>{connection='connected';render()}; es.onerror=()=>{connection='reconnecting';render()}; es.addEventListener('snapshot',e=>setRuns(JSON.parse(e.data).runs||[])); es.addEventListener('runs.updated',e=>updateRun(JSON.parse(e.data).run));
</script></body></html>`;
  return page.replace("__TOKEN__", JSON.stringify(token));
}
