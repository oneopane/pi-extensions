export interface PamCommandMetadata {
  name: string;
  description: string;
  usage: string;
  aliases?: string[];
  flags?: string[];
  refs?: string;
  examples?: string[];
}

export const PAM_TOP_LEVEL_COMMANDS: PamCommandMetadata[] = [
  { name: "help", description: "Show PAM command help, examples, aliases, refs, and flags.", usage: "/pam help [command]", aliases: ["/pam:help"], examples: ["/pam help fb note", "/pam help registry reload", "/pam help refs"] },
  { name: "home", description: "Open the PAM attention and object palette.", usage: "/pam home", aliases: ["/pam"], examples: ["/pam", "/pam home"] },
  { name: "status", description: "Show PAM health, queue counts, running work, and attention summary.", usage: "/pam status [--events]", aliases: ["/pam:status"], flags: ["--events"] },
  { name: "jobs", description: "Compact background lifecycle surface: list, show, await, logs, cancel, or reconcile PAM jobs.", usage: "/pam jobs [list|show|await|logs|cancel|reconcile] [id] [--mode soft|hard] [--reason <text>]", aliases: ["/pam status <id>", "/pam await <id>", "/pam stop <id>"], flags: ["--mode soft|hard", "--reason <text>"], examples: ["/pam jobs", "/pam jobs show background:abc", "/pam jobs logs bg-123", "/pam stop bg-123"] },
  { name: "inspect", description: "Open the inspector for any PAM object ref.", usage: "/pam inspect <ref> [--branch active|all] [--all-branches]", aliases: ["/pam open <ref>", "/pam:open"] },
  { name: "open", description: "Open the inspector for any PAM object ref.", usage: "/pam open <ref> [--branch active|all]", aliases: ["/pam inspect <ref>", "/pam:open"] },
  { name: "search", description: "Search PAM runs, agents, manifests, policies, and artifacts.", usage: "/pam search [query...]", aliases: ["/pam:search"] },
  { name: "browse", description: "Browse PAM objects by type.", usage: "/pam browse <type> [query...]", aliases: ["/pam list <type>", "/pam:list"] },
  { name: "list", description: "Browse PAM objects by type.", usage: "/pam list <type> [query...]", aliases: ["/pam browse <type>", "/pam:list"] },
  { name: "attention", description: "Review PAM items needing operator attention.", usage: "/pam attention", aliases: ["/pam:attention"] },
  { name: "topology", description: "View graph relationships around a PAM object.", usage: "/pam topology <ref> [--branch active|all]", aliases: ["/pam:topology"] },
  { name: "timeline", description: "View chronological events for a PAM object.", usage: "/pam timeline <ref> [--branch active|all]", aliases: ["/pam:timeline"] },
  { name: "lineage", description: "View provenance and parent/child links for a PAM object.", usage: "/pam lineage <ref> [--branch active|all]", aliases: ["/pam:lineage"] },
  { name: "diff", description: "Compare two manifests or two agent revisions.", usage: "/pam diff <refA> <refB>", aliases: ["/pam:diff"] },
  { name: "policy", description: "List policies or explain policy decisions for a PAM object.", usage: "/pam policy explain <ref> | /pam policy list", aliases: ["/pam explain-policy <ref>", "/pam:policy:explain"], refs: "Any PAM object ref for explain; policy IDs for list filtering.", examples: ["/pam policy explain invocation:inv-123", "/pam policy list"] },
  { name: "explain-policy", description: "Explain policy decisions for a PAM object.", usage: "/pam explain-policy <ref>", aliases: ["/pam policy explain <ref>", "/pam:policy:explain"], refs: "Any PAM object ref.", examples: ["/pam explain-policy run:run-123"] },
  { name: "run", description: "Run one PAM target, start a guided typed-agent/program run, or open an existing run.", usage: "/pam run <target> [task] [--background] | /pam run program <id|--path path> [--input <json>] | /pam run show <run-id> | /pam run live <run-id>", aliases: ["/pam:run", "/pam program run <id>", "/pam monitor <id>"] },
  { name: "flow", description: "Preview, run, or draft a TypeScript workflow from natural language.", usage: "/pam flow [preview|run|draft] <workflow spec>", aliases: ["/pam flow preview ..."] },
  { name: "scratchpad", description: "Preview, run, or show TypeScript PAM scratchpads with workflow-like progress and result refs.", usage: "/pam scratchpad preview|run --source-file <path> [--input <json>] [--policy <id>] [--preview-hash <hash>] | /pam scratchpad show <programRunId> [--max-bytes <n>]", aliases: ["/pam sp preview --source-file scratch.ts", "/pam sp run --source-file scratch.ts", "/pam sp show <programRunId>", "/pam:scratchpad"], refs: "Scratchpad ProgramRun IDs returned by pam_scratchpad run; source files are local TypeScript scratchpads.", flags: ["--source-file <path>", "--source <typescript>", "--input <json>", "--policy <id>", "--timeout-ms <n>", "--preview-hash <hash>", "--max-bytes <n>"], examples: ["/pam scratchpad preview --source-file scratch.ts", "/pam scratchpad run --source-file scratch.ts --input '{\"task\":\"x\"}' --preview-hash <hash>", "/pam scratchpad show flow-abc", "/pam sp flow-abc"] },
  { name: "program", description: "Alias group for PAM programs; canonical run command is /pam run program.", usage: "/pam program run <id|--path path> | /pam program list | /pam program <id>", aliases: ["/pam run program <id>", "/pam registry programs", "/pam registry show program <id>"] },
  { name: "action", description: "Open the PAM action runner for common object/program operations.", usage: "/pam action", aliases: ["/pam:action"] },
  { name: "monitor", description: "Open the latest or selected active PAM object monitor.", usage: "/pam monitor [run-id|run:<id>|invocation:<id>|programRun:<id>|agentSessionBinding:<id>] [--run <id>]", aliases: ["/pam:monitor"] },
  { name: "loop", description: "Find, list, or watch active/recent pamLoop ProgramRuns.", usage: "/pam loop | /pam loop list | /pam loop watch programRun:<id>", aliases: ["/pam:loop"], refs: "pamLoop ProgramRun refs, e.g. programRun:pr_123.", examples: ["/pam loop", "/pam loop list", "/pam loop watch programRun:pr_123"] },
  { name: "queue", description: "List queued PAM-native tasks.", usage: "/pam queue", aliases: ["/pam:queue"] },
  { name: "dispatch", description: "Dispatch one queued PAM task through the SDK backend.", usage: "/pam dispatch [--task <id>] [--dry-run] [--timeout-ms <n>]", aliases: ["/pam:dispatch"] },
  { name: "manifest", description: "Open an invocation execution manifest.", usage: "/pam manifest <id|manifest:<id>>", aliases: ["/pam:manifest"] },
  { name: "replay", description: "Replay a replayable invocation manifest.", usage: "/pam replay <manifest-id|manifest:<id>>", aliases: ["/pam:replay"] },
  { name: "registry", description: "Reload or browse typed agents, programs, prompts, policies, and revisions.", usage: "/pam registry reload|agents|programs|prompts|policies|show|approve ...", aliases: ["/pam reg ...", "/pam route", "/pam reload", "/pam agents", "/pam policies", "/pam:reg:reload"] },
  { name: "reg", description: "Reload or browse typed agents, programs, prompts, policies, and revisions.", usage: "/pam reg reload|agents|programs|prompts|policies|show|approve ...", aliases: ["/pam registry ...", "/pam:reg:reload"] },
  { name: "fb", description: "Record and inspect PAM feedback, annotations, decisions, protocol notes, and evidence.", usage: "/pam fb note|decision|list|annotate|find-session|think|protocol|iteration|oracle|parallel ...", aliases: ["/pam feedback", "/pam:fb:*"] },
  { name: "feedback", description: "Record and inspect PAM feedback, annotations, decisions, protocol notes, and evidence.", usage: "/pam feedback note|decision|list|annotate|find-session|think|protocol|iteration|oracle|parallel ...", aliases: ["/pam fb", "/pam:fb:*"] },
  { name: "audit", description: "Generate session/run audit artifacts, gate checks, operations reports, or live run status.", usage: "/pam audit session|run|gates|report|live ...", aliases: ["/pam:audit"] },
  { name: "artifact", description: "Link an artifact path or read a safe bounded excerpt.", usage: "/pam artifact link --path <path> [--type <type>] | /pam artifact excerpt --path <path> [--max-bytes <n>] [--sha256 <hash>]", aliases: ["/pam:artifact", "/pam:artifact:excerpt"] },
  { name: "schema", description: "Validate a PAM schema, artifact, or orchestration definition.", usage: "/pam schema validate [--schema <path>] [--artifact <path>] [--definition <name>]", aliases: ["/pam:schema"] },
  { name: "dashboard", description: "Open the PAM dashboard modal.", usage: "/pam dashboard", aliases: ["/pam:dashboard"] },
  { name: "manual", description: "Open the PAM user manual.", usage: "/pam manual", aliases: ["/pam:manual"] },
  { name: "latest", description: "Open the latest run, invocation, manifest, or object.", usage: "/pam latest [run|invocation|manifest]", aliases: ["/pam:latest"] },
  { name: "failures", description: "List recent failed, blocked, cancelled, or output-invalid PAM objects.", usage: "/pam failures", aliases: ["/pam:failures"] },
  { name: "inbox", description: "List, read, or acknowledge PAM agent messages.", usage: "/pam inbox [read <message-id>|ack <message-id>]", aliases: ["/pam:inbox"] },
  { name: "interrupt", description: "Advanced granular soft or hard interrupt for active PAM background work. Compact lifecycle uses /pam jobs cancel or /pam stop.", usage: "/pam interrupt <run:<id>|invocation:<id>|background:<id>|id> [--mode soft|hard] [--reason <text>]", aliases: ["/pam:interrupt"] },
  { name: "resume", description: "Advanced granular follow-up for a stored PAM normal Pi session; not part of the compact pam_jobs MVP lifecycle.", usage: "/pam resume <invocation:<id>|agentSessionBinding:<id>|programRun:<id>|run:<id>|background:<id>|id> <message...> [--timeout-ms <n>]", aliases: ["/pam:resume"] },
  { name: "doctor", description: "Run compact PAM doctor diagnostics for registry, agents, workflows, policy, storage, runtime, daemon, sessions, artifacts, audit, and UI readiness.", usage: "/pam doctor [scope] [--format summary|detailed|json]", aliases: ["/pam:doctor"] },
  { name: "ui", description: "Configure or cycle PAM tool box display mode and activity filtering for future renders.", usage: "/pam ui mode <normal|compact|expanded|debug|audit|copy-friendly|answer-only> | /pam ui cycle | /pam ui activity <none|significant|errors|tools|all-counted|forensic>", examples: ["/pam ui mode debug", "/pam ui cycle", "/pam ui activity errors", "/pam ui mode normal"] },
  { name: "agents", description: "List typed PAM agent definitions from the registry.", usage: "/pam agents [query]", aliases: ["/pam registry agents", "/pam:agents"] },
  { name: "agent", description: "Show a typed PAM agent definition.", usage: "/pam agent <id>", aliases: ["/pam registry show agent <id>"] },
  { name: "policies", description: "List PAM policy definitions from the registry.", usage: "/pam policies [query]", aliases: ["/pam registry policies", "/pam:policies"] },
  { name: "prompts", description: "List typed PAM prompt definitions from the registry.", usage: "/pam prompts [query]", aliases: ["/pam registry prompts", "/pam:prompts"] },
  { name: "approve", description: "Approve and activate an agent draft revision.", usage: "/pam approve <revision-id>", aliases: ["/pam registry approve <revision-id>", "/pam:approve"] }
];

export const PAM_DETAILED_COMMANDS: PamCommandMetadata[] = [
  { name: "policy explain", description: "Explain policy decisions for a PAM object.", usage: "/pam policy explain <ref>", aliases: ["/pam explain-policy <ref>", "/pam:policy:explain"], refs: "Any PAM object ref.", examples: ["/pam policy explain invocation:inv-123"] },
  { name: "policy list", description: "List builtin and typed PAM policy definitions.", usage: "/pam policy list [query]", aliases: ["/pam policies", "/pam registry policies", "/pam:policies"], examples: ["/pam policy list read"] },
  { name: "run show", description: "Open an existing durable PAM run by ID.", usage: "/pam run show <run-id|run:<id>>", aliases: ["/pam run --run <id>", "/pam monitor <id>"], refs: "Bare run ID or run:<id> accepted.", examples: ["/pam run show run-abc", "/pam run show run:run-abc"] },
  { name: "run live", description: "Show live run audit status without writing an artifact.", usage: "/pam run live <run-id|run:<id>>", aliases: ["/pam audit live --run <id>"], examples: ["/pam run live run-abc"] },
  { name: "scratchpad preview", description: "Preview a TypeScript scratchpad from a source file or inline source and return sourceHash/previewHash plus diagnostics.", usage: "/pam scratchpad preview --source-file <path> [--policy <id>]", aliases: ["/pam sp preview --source-file <path>", "/pam:scratchpad preview --source-file <path>"], flags: ["--source-file <path>", "--source <typescript>", "--policy <id>"], examples: ["/pam scratchpad preview --source-file scratch.ts"] },
  { name: "scratchpad run", description: "Run a reviewed TypeScript scratchpad from a source file or inline source and stream workflow-like progress.", usage: "/pam scratchpad run --source-file <path> [--input <json>] [--policy <id>] [--preview-hash <hash>] [--timeout-ms <n>]", aliases: ["/pam sp run --source-file <path>", "/pam:scratchpad run --source-file <path>"], flags: ["--source-file <path>", "--source <typescript>", "--input <json>", "--policy <id>", "--preview-hash <hash>", "--timeout-ms <n>", "--name <label>"], examples: ["/pam scratchpad run --source-file scratch.ts --input '{\"task\":\"x\"}' --preview-hash <hash>"] },
  { name: "scratchpad show", description: "Show a scratchpad ProgramRun with the same workflow-like snapshot used by live run updates.", usage: "/pam scratchpad show <programRunId|programRun:<id>> [--max-bytes <n>]", aliases: ["/pam sp show <id>", "/pam:scratchpad show <id>"], refs: "Scratchpad ProgramRun id returned by pam_scratchpad run.", flags: ["--max-bytes <n>"], examples: ["/pam scratchpad show flow-abc", "/pam sp show programRun:flow-abc"] },
  { name: "jobs", description: "Compact background lifecycle surface: list, show, await, logs, cancel, or reconcile PAM jobs.", usage: "/pam jobs [list|show|await|logs|cancel|reconcile] [id] [--mode soft|hard] [--reason <text>]", aliases: ["/pam status <id>", "/pam await <id>", "/pam stop <id>"], flags: ["--mode soft|hard", "--reason <text>"], examples: ["/pam jobs show bg-123", "/pam jobs logs bg-123", "/pam jobs cancel bg-123 --mode soft"] },
  { name: "registry reload", description: "Reload trusted local PAM agents, prompts, and policies.", usage: "/pam registry reload [--cwd <path>] [--project-root <path>] [--global-root <path>]", aliases: ["/pam reg reload", "/pam:reg:reload"], flags: ["--cwd <path>", "--project-root <path>", "--global-root <path>"], examples: ["/pam registry reload"] },
  { name: "registry agents", description: "List typed PAM agent definitions, not durable sessions.", usage: "/pam registry agents [query]", aliases: ["/pam agents", "/pam:agents"], examples: ["/pam registry agents docs"] },
  { name: "registry show agent", description: "Show schema/defaults/revision status for a typed agent definition.", usage: "/pam registry show agent <id>", aliases: ["/pam agent <id>"], examples: ["/pam registry show agent repo-summarizer"] },
  { name: "registry programs", description: "List built-in and trusted local PAM programs.", usage: "/pam registry programs [query]", aliases: ["/pam program list"], examples: ["/pam registry programs"] },
  { name: "registry show program", description: "Show trust, schema, source, and recent runs for a PAM program.", usage: "/pam registry show program <id>", aliases: ["/pam program <id>"], examples: ["/pam registry show program std.ralph.loop"] },
  { name: "run program", description: "Run a built-in, Flow IR, or explicitly trusted local TypeScript PAM program.", usage: "/pam run program <id> | /pam run program --path .pi/pam/programs/foo.flow.json | /pam run program --path .pi/pam/programs/foo.ts", aliases: ["/pam program run <id>"], examples: ["/pam run program std.ralph.loop"] },
  { name: "registry show prompt", description: "Show a typed prompt registry record.", usage: "/pam registry show prompt <id>", aliases: ["/pam:prompts"], examples: ["/pam registry show prompt review-template"] },
  { name: "registry show policy", description: "Show a typed or builtin policy definition.", usage: "/pam registry show policy <id>", aliases: ["/pam policy list", "/pam:policies"], examples: ["/pam registry show policy read-only"] },
  { name: "registry prompts", description: "List typed PAM prompt definitions.", usage: "/pam registry prompts [query]", aliases: ["/pam prompts", "/pam:prompts"] },
  { name: "registry policies", description: "List builtin and typed PAM policy definitions.", usage: "/pam registry policies [query]", aliases: ["/pam policies", "/pam policy list", "/pam:policies"] },
  { name: "registry approve", description: "Approve and activate a reviewed draft agent revision.", usage: "/pam registry approve <revision-id>", aliases: ["/pam approve <revision-id>", "/pam:approve"], examples: ["/pam registry approve rev_123"] },
  { name: "fb note", description: "Record a PAM feedback note through Improvement Kit.", usage: "/pam fb note <text...> [--topic <id>] [--evidence <a,b>] [--session <path>]", aliases: ["/pam:fb:note"], flags: ["--note <text>", "--topic <id>", "--evidence <a,b>", "--session <path>"], examples: ["/pam fb note autocomplete should prefer canonical commands --topic ux"] },
  { name: "fb decision", description: "Record a durable PAM design or process decision through Improvement Kit.", usage: "/pam fb decision --topic <id> --decision <text> --reason <text> [--evidence <a,b>] [--session <path>]", aliases: ["/pam:fb:decision"], flags: ["--topic <id>", "--decision <text>", "--reason <text>", "--evidence <a,b>", "--session <path>"] },
  { name: "fb list", description: "List recent PAM Improvement Kit feedback records.", usage: "/pam fb list [--n <n>] [--topic <id>]", aliases: ["/pam:fb:list"], flags: ["--n <n>", "--topic <id>"] },
  { name: "fb annotate", description: "Attach a PAM feedback annotation through Improvement Kit.", usage: "/pam fb annotate [--note <text> | trailing note...] [--labels <a,b>] [--severity info|warn|error|critical] [--classification GAP|FIX|note] [--run <id>] [--task <id>] [--agent <id>] [--artifacts <a,b>] [--session <path>]", aliases: ["/pam:fb:annotate"], flags: ["--note <text>", "--labels <a,b>", "--severity info|warn|error|critical", "--classification GAP|FIX|note", "--run <id>", "--task <id>", "--agent <id>", "--artifacts <a,b>", "--session <path>"] },
  { name: "fb protocol", description: "Record a PAM protocol or coordination discussion through Improvement Kit.", usage: "/pam fb protocol <topic> <notes...> | --topic <id> --notes <text>", aliases: ["/pam:fb:protocol"], flags: ["--topic <id>", "--notes <text>", "--evidence <a,b>", "--session <path>"] },
  { name: "fb iteration", description: "Record an Improvement Kit iteration-loop protocol signal for PAM.", usage: "/pam fb iteration --worker <n> --validator <n> --reason <text>", aliases: ["/pam:fb:iteration"], flags: ["--worker <n>", "--validator <n>", "--reason <text>", "--session <path>"] },
  { name: "fb oracle", description: "Record an Improvement Kit question for human/oracle routing in PAM.", usage: "/pam fb oracle --kind <type> --question <text> [--evidence <a,b>]", aliases: ["/pam:fb:oracle"], flags: ["--kind <type>", "--question <text>", "--evidence <a,b>", "--session <path>"] },
  { name: "fb parallel", description: "Record an Improvement Kit parallelization opportunity or plan for PAM.", usage: "/pam fb parallel --plan-id <id> --items <a,b,c>", aliases: ["/pam:fb:parallel"], flags: ["--plan-id <id>", "--items <a,b,c>", "--session <path>"] },
  { name: "fb find-session", description: "Search prior Pi sessions with Improvement Kit bounded evidence search.", usage: "/pam fb find-session <query...> [--root <path>] [--since <date>] [--limit <n>] [--record]", aliases: ["/pam:fb:find"], flags: ["--query <text>", "--root <path>", "--since <date>", "--limit <n>", "--record"] },
  { name: "fb think", description: "Turn freeform PAM feedback into Improvement Kit records and evidence searches.", usage: "/pam fb think <freeform feedback/request>", aliases: ["/pam:fb:think"], examples: ["/pam fb think capture this UX issue as an improvement note"] },
  { name: "audit session", description: "Generate an audit artifact for a Pi session.", usage: "/pam audit session [--session <path>] [--out-dir <path>]", aliases: ["/pam:audit session"], flags: ["--session <path>", "--out-dir <path>"] },
  { name: "audit run", description: "Generate an audit artifact for a PAM run.", usage: "/pam audit run --run <id> [--out-dir <path>]", aliases: ["/pam:audit run"], flags: ["--run <id>", "--out-dir <path>"] },
  { name: "audit gates", description: "Evaluate audit gates for an artifact.", usage: "/pam audit gates --artifact <path>", aliases: ["/pam:audit gates"], flags: ["--artifact <path>"] },
  { name: "audit report", description: "Generate a PAM operations report.", usage: "/pam audit report [--out-dir <path>]", aliases: ["/pam:audit report"], flags: ["--out-dir <path>"] },
  { name: "audit live", description: "Show live run audit status without producing an artifact.", usage: "/pam audit live --run <id>", aliases: ["/pam run live <id>"], flags: ["--run <id>"] },
  { name: "artifact link", description: "Link an artifact path into PAM metadata without embedding raw content.", usage: "/pam artifact link --path <path> [--id <id>] [--type <type>] [--mime <mime>]", aliases: ["/pam:artifact"], flags: ["--path <path>", "--id <id>", "--type <type>", "--mime <mime>"] },
  { name: "artifact excerpt", description: "Read a safe bounded artifact excerpt with optional hash verification.", usage: "/pam artifact excerpt (--path <path> | --id <id>) [--max-bytes <n>] [--sha256 <hash>]", aliases: ["/pam:artifact:excerpt"], flags: ["--path <path>", "--id <id>", "--max-bytes <n>", "--sha256 <hash>"] },
  { name: "schema validate", description: "Validate a PAM schema, artifact, or orchestration definition.", usage: "/pam schema validate [--schema <path>] [--artifact <path>] [--definition <name>]", aliases: ["/pam:schema"], flags: ["--schema <path>", "--artifact <path>", "--definition <name>"] },
  { name: "queue", description: "List queued PAM-native tasks.", usage: "/pam queue", aliases: ["/pam:queue"] },
  { name: "dispatch", description: "Dispatch one queued PAM task through the SDK backend.", usage: "/pam dispatch [--task <id>] [--dry-run] [--timeout-ms <n>]", aliases: ["/pam:dispatch"], flags: ["--task <id>", "--dry-run", "--timeout-ms <n>"] },
  { name: "monitor", description: "Open the latest or selected active object monitor.", usage: "/pam monitor [run-id|run:<id>|invocation:<id>|programRun:<id>|agentSessionBinding:<id>] [--run <id>]", aliases: ["/pam:monitor"], flags: ["--run <id>"] },
  { name: "loop list", description: "List active/recent pamLoop ProgramRuns as text.", usage: "/pam loop list [--limit <n>]", aliases: ["/pam:loop list"], flags: ["--limit <n>"], examples: ["/pam loop list"] },
  { name: "loop watch", description: "Open the transcript-first watcher for a pamLoop ProgramRun.", usage: "/pam loop watch programRun:<id>", aliases: ["/pam:loop watch programRun:<id>"], refs: "programRun:<id> for a pamLoop ProgramRun; bare ProgramRun id is also accepted.", examples: ["/pam loop watch programRun:pr_123"] },
  { name: "manifest", description: "Open an invocation execution manifest.", usage: "/pam manifest <id|manifest:<id>>", aliases: ["/pam:manifest"] },
  { name: "replay", description: "Replay a replayable invocation manifest.", usage: "/pam replay <manifest-id|manifest:<id>>", aliases: ["/pam:replay"] },
  { name: "latest", description: "Open the latest run, invocation, manifest, or object.", usage: "/pam latest [run|invocation|manifest]", aliases: ["/pam:latest"] },
  { name: "failures", description: "List recent failed, blocked, cancelled, or output-invalid PAM objects.", usage: "/pam failures", aliases: ["/pam:failures"] },
  { name: "inbox read", description: "Read a PAM agent message.", usage: "/pam inbox read <message-id>", aliases: ["/pam:inbox read"] },
  { name: "inbox ack", description: "Acknowledge a PAM agent message.", usage: "/pam inbox ack <message-id>", aliases: ["/pam:inbox ack"] },
  { name: "interrupt", description: "Advanced granular soft or hard interrupt for active PAM background work. Compact lifecycle uses /pam jobs cancel or /pam stop.", usage: "/pam interrupt <run:<id>|invocation:<id>|background:<id>|id> [--mode soft|hard] [--reason <text>]", aliases: ["/pam:interrupt"], flags: ["--mode soft|hard", "--reason <text>"] },
  { name: "resume", description: "Advanced granular follow-up for a stored PAM normal Pi session; active steering remains deferred and compact pam_jobs does not promise resume.", usage: "/pam resume <invocation:<id>|agentSessionBinding:<id>|programRun:<id>|run:<id>|background:<id>|id> <message...> [--timeout-ms <n>]", aliases: ["/pam:resume"], flags: ["--timeout-ms <n>"] },
  { name: "doctor", description: "Run compact PAM doctor diagnostics for registry, agents, workflows, policy, storage, runtime, daemon, sessions, artifacts, audit, and UI readiness.", usage: "/pam doctor [scope] [--format summary|detailed|json]", aliases: ["/pam:doctor"] }
];

function normalizeCommandLookup(value: string): string {
  return value.trim().replace(/^\/pam:?\s*/, "").replace(/^pam:/, "").replace(/:/g, " ").replace(/<[^>]+>/g, "").replace(/\[[^\]]+\]/g, "").replace(/\|/g, " ").replace(/\s+/g, " ").trim();
}

export function pamCommandByName(name: string): PamCommandMetadata | undefined {
  const normalized = normalizeCommandLookup(name);
  return [...PAM_DETAILED_COMMANDS, ...PAM_TOP_LEVEL_COMMANDS].find(command => command.name === normalized || command.aliases?.some(alias => normalizeCommandLookup(alias) === normalized));
}

export function pamCommandDescription(name: string, fallback = "Run a PAM command."): string {
  if (name === "pam") return pamCommandByName("home")?.description ?? fallback;
  return pamCommandByName(name)?.description ?? fallback;
}

export function formatPamCommandHelp(command: PamCommandMetadata): string {
  const lines = [command.description, `Usage: ${command.usage}`];
  if (command.aliases?.length) lines.push(`Aliases: ${command.aliases.join(", ")}`);
  if (command.refs) lines.push(`Refs: ${command.refs}`);
  if (command.flags?.length) lines.push("Flags:", ...command.flags.map(flag => `  ${flag}`));
  if (command.examples?.length) lines.push("Examples:", ...command.examples.map(example => `  ${example}`));
  return lines.join("\n");
}
