# Decision log

## Confirmed decisions

1. **Primary loop UX is transcript/session-first.**  
   The watcher defaults to live agent/session output for each iteration; durable state is secondary and toggleable.

2. **Use a dedicated loop watcher.**  
   Direct path: `/pam loop watch programRun:<id>`. This avoids overloading `/pam monitor`.

3. **Add active-loop picker.**  
   `/pam loop` opens active/recent loop discovery and routes selected loops to the same watcher.

4. **Add headless list fallback.**  
   `/pam loop list` prints active/recent loops for non-custom UI contexts and scripting.

5. **Use slash-command argument completions for MVP.**  
   `/pam loop watch <tab>` completes active/recent `pamLoop` ProgramRuns first. No custom autocomplete provider is required for the MVP.

6. **Dashboard becomes an active-work hub, not a transcript container.**  
   `/pam dashboard` gains an Active Work panel; selecting a loop opens the watcher.

7. **Keep `/pam monitor` generic.**  
   It may later hint/delegate for `pamLoop`, but first implementation should not silently change semantics.

8. **Durable runtime remains source of truth.**  
   ProgramRun/NodeRun/events/checkpoints/observations/session bindings are canonical. TUI state is local view/cache state.

9. **Manual/discoverable opening first.**  
   Do not auto-open watchers for all background loops by default.

10. **No PAM transcript store.**  
   Transcript content should come from Pi session refs/files or future Pi session APIs.

## Rejected alternatives

### Extend `/pam monitor programRun:<id>` into loop watcher as primary

Rejected because `/pam monitor` currently opens a generic object/projection inspector, and loop transcript following needs loop-specific UX/keybindings. Overloading monitor would surprise existing users.

### Embed full transcript stream in dashboard

Rejected because dashboard is broad discovery/status UI. Full transcript streaming would dominate the surface and complicate focus and keybindings.

### Projection-first MVP with streaming later

Rejected because it fails the core product goal: showing live agent/session output by default.

### Shared schema/form UI as the primary live view

Rejected because schema/form UI is useful for bounded structured state, not a streaming transcript experience. It may support the secondary state toggle only.

## Rationale summary

The existing code already has durable loop events, ProgramRun/NodeRun projections, and session bindings. The missing pieces are UX composition, active-loop discovery, autocomplete, dashboard routing, and robust iteration-to-child-session correlation. A dedicated watcher maximizes product fit while preserving existing object inspection and durable architecture.
