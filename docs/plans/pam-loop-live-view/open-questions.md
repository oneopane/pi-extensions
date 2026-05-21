# Open questions

## Blocking for implementation start

1. **Exact scope mechanism for child parentage**  
   Should `FlowRuntimeImpl` track a generic current `parentNodeRunId`, or a loop-specific scope that also carries `{ loopKind, iteration }` metadata? Recommendation: generic parent node scope plus optional loop metadata.

2. **Transcript rendering format**  
   The exact Pi session entry format for all provider streams is broader than this RFC verified. MVP should use `parsePiSession(...)` active branch plus bounded JSONL tail fallback, then refine renderers with real examples.

3. **Polling intervals and truncation limits**  
   Choose defaults during implementation. Suggested starting points: durable model every 1000–2000 ms in live mode, session file tail every 500–1000 ms for selected session, max transcript tail 200–500 lines or bounded bytes.

4. **Dashboard Active Work row scope**  
   Decide exact inclusion limits: e.g. active items plus last 10 recent loops/invocations/sessions. Recommendation: active first, then most recent bounded list.

## Non-blocking / can defer

1. Should `/pam:loop` be registered as a direct alias in MVP or later?
2. Should `/pam monitor programRun:<id>` show a hint/action for `pamLoop` immediately?
3. Should auto-open be added for interactive loop starts? Current decision: no; manual/discoverable first.
4. How should nested loops render long-term: separate ProgramRuns, nested cards, or flattened view?
5. Should state snapshots have configurable redaction/truncation per schema?
6. Should the watcher expose resume/follow-up actions for interactable sessions, or only open/show session paths in MVP?
7. Should multiple sessions per iteration use tabs, stacked cards, or split panes? Recommendation for MVP: focused transcript plus compact session tabs/rows.
8. Should historical transcript rendering parse all active branch entries or only bounded tail?

## Explicit assumptions to verify during implementation

- `AgentSessionBindingProjection.sessionFile` is the best current source for transcript file path.
- Existing `parsePiSession(...)` is sufficient for a first transcript view, though specialized rendering may improve readability.
- Active/recent loop discovery can be derived from durable execution index without new indexes.
- Existing custom UI test harness is sufficient for watcher/picker component tests.
