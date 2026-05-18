import { defineAgent } from "../../extensions/pam/src/sdk";
import { SessionLibrarianInput, SessionLibrarianOutput } from "../lib/pamSchemas";
import { legacySystem, renderInput } from "../lib/pamAgentShared";

export default defineAgent({
  id: "session-librarian",
  description: "Finds evidence in local Pi session JSONL files using bounded session search/excerpt workflow semantics.",
  metadata: { category: "exploration", cost: "CHEAP", triggers: [{ domain: "Session evidence", trigger: "Find prior decisions, tool evidence, or conversation history in local Pi sessions" }], useWhen: ["Past session evidence", "Recover prior decisions", "Audit local Pi JSONL history"], avoidWhen: ["External docs", "Current repo code search", "Source edits"] },
  input: SessionLibrarianInput,
  output: SessionLibrarianOutput,
  defaults: { policy: "session-librarian-tools", thinkingLevel: "low" },
  system: legacySystem("session-librarian.md", "\n- In typed PAM delegated sessions, pam_session_search and pam_session_excerpt are exposed by the session-librarian-tools policy. Return bestMatches as SessionSearchHit records and evidence as EvidenceItem records."),
  task: ctx => renderInput(ctx.input),
});
