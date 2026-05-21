# Review log

This document captures design-review notes that should be revisited before freezing the RFC. Notes here can reference accepted baseline assumptions without necessarily overturning them yet.

## 2026-05-21 — Transcript storage: Pi JSONL canonical for v0

### Current baseline

The current RFC says: **Pi JSONL remains canonical for transcript content in v0**.

That baseline is still reasonable for compatibility and prototype speed, but it needs a more precise decision before implementation.

### Nuance to decide

“Pi JSONL remains canonical” should not imply that the daemon must accept Pi's default file organization unchanged or that JSONL files are the only durable structure we maintain.

For v0, we likely want:

- Pi JSONL files as the canonical transcript byte/content format;
- daemon-controlled organization for daemon-created JSONL files;
- a daemon session-file registry that records canonical paths, original/imported paths, Pi `sessionId`, `sessionFileId`, workspace/project links, runtime links, and provenance;
- derived indexes over JSONL files for summaries, entry lookup, branch/tree metadata, search, and graph links;
- optional hashing/checksums for files and possibly entry ranges so indexes can be validated and rebuilt;
- no full duplicate transcript database unless explicitly needed for performance, search, or future migration.

### Open design choices

1. **File organization**
   - Should daemon-created sessions live under a daemon-managed tree by workspace/project/runtime/date?
   - Should imported/existing Pi session files stay in place with registry links, or be copied into daemon-managed storage?
   - Do we need stable symlinks or user-visible aliases?

2. **Canonical identity**
   - Is canonical transcript identity the JSONL file realpath, Pi `sessionId`, daemon `sessionFileId`, content hash, or a combination?
   - How do we handle moved/renamed/imported files?

3. **Indexing**
   - Which indexes are required for v0: session summary, entry id lookup, active leaf, branch tree, timestamps, first user prompt, tool calls, attachments?
   - Which indexes are optional/later: full-text search, embeddings, cross-session references, semantic context packs?

4. **Hashing/integrity**
   - Do we hash whole files, byte ranges, individual entries, or normalized message content?
   - Are hashes for change detection only, deduplication, provenance, or future content-addressed storage?

5. **Future migration**
   - What invariants make it easy to move from JSONL-canonical transcripts to graph-native transcripts later?
   - Should daemon graph edges point to `sessionFileId + entryId`, `sessionFileId + byte range`, or a daemon-normalized `sessionEntryId`?

### Tentative direction

Keep Pi JSONL canonical for v0 transcript content, but let the daemon own the **organization, registry, indexes, hashes, and links** around those files.

In other words: JSONL is the transcript storage format for v0, not the entire transcript-management architecture.

## 2026-05-21 — OpenTUI UI design and extension component model

### Current baseline

The RFC currently treats the OpenTUI/Solid workbench as a daemon client and defers detailed UI/component design to later documents.

That is acceptable for the runtime-control RFC pass, but the eventual UI architecture should be deliberate rather than an incidental port of current Pi extension overlays.

### Nuance to decide

We should design the OpenTUI UI system as a first-class product surface:

- use OpenTUI/Solid idiomatically instead of wrapping old Pi TUI components mechanically;
- define a coherent component vocabulary for workbench panels, transcripts, composers, dialogs, inspectors, pickers, forms, attention items, and job views;
- decide what kinds of extension-like UI surfaces are allowed in the workbench;
- make structured daemon-brokered UI requests map onto designed OpenTUI components;
- avoid accidentally recreating arbitrary `ctx.ui.custom()` compatibility as the product contract.

### Open design choices

1. What is the base component system for the workbench: panels, rails, overlays, forms, lists, inspectors, timelines, transcript entries, command palette, etc.?
2. Which UI extension points should daemon services and curated bundles be allowed to contribute to?
3. Are extension-provided UI surfaces declarative specs, predefined component kinds, custom OpenTUI/Solid code, or all of the above under capability policy?
4. How should attention requests, context/artifact preparation views, and orchestration views share UI primitives?
5. What OpenTUI/Solid constraints—focus, textarea behavior, virtualization, styling, portals, high-rate updates—must shape the component design?

### Tentative direction

Do not solve this before the runtime lifecycle/protocol docs, but add a dedicated UI design pass before implementation hardens. The workbench should have an intentional OpenTUI-native design system and a constrained UI-extension model, not a compatibility-shaped bridge from current Pi extension UI.

## 2026-05-21 — OpenTUI/OpenCode UI architecture research

### Current baseline

The OpenTUI/OpenCode follow-up research validates the daemon-client architecture and strengthens the need for deliberate UI design before implementation hardens.

OpenTUI/Solid is a credible frontend substrate because it provides a Solid retained tree, terminal primitives, keyboard/paste/mouse handling, portals, scroll containers, markdown/code/diff primitives, text editing primitives, and a deterministic test renderer.

OpenCode is useful architecture prior art for provider stacks, normalized stores, event batching, keymap layers/modes, dialogs, command palettes, prompt composition, and attention handling. It is not a product blueprint for a daemon that supervises multiple live Pi runtimes.

### Nuance to decide

The UI RFC should explicitly preserve these boundaries:

- the OpenTUI app is a reconnectable daemon client only;
- daemon owns runtime lifecycle, controller leases, replay state, extension UI request lifecycle, and durable attention;
- frontend sends typed intents such as `prompt`, `steer`, `follow-up`, and `abort-takeover`;
- frontend uses normalized stores and reducers, not direct WebSocket-to-component mutation;
- daemon-brokered extension UI is declarative/schema-validated, not arbitrary Solid/OpenTUI code;
- trusted local frontend plugins, if any, are a separate trust boundary.

### Open design choices

1. Exact provider stack and local store shape.
2. Default keybindings and submit/newline behavior.
3. Transcript rendering strategy under very large/high-rate streams.
4. Renderer lifecycle decisions: alternate screen, mouse, paste, focus/blur notifications, cleanup.
5. Whether `input`/`editor` broker requests belong in v0.5 or v1.
6. Whether trusted local plugin slots are part of the initial product at all.

### Tentative direction

Update the UI, broker, and testing RFC docs to reflect the research:

- design an OpenTUI-native component vocabulary;
- use OpenCode-style provider/keymap/dialog patterns selectively;
- require reducer/event batching and reconnect/replay tests;
- treat transcript scale, high-rate deltas, composer behavior, focus/keymaps, and terminal lifecycle as blocking spikes;
- keep brokered extension UI constrained and declarative.
