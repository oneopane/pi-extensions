# AGENTS.md

> Purpose: package-specific architecture and boundaries.


## 1. Package role

- Generic feedback, schema forms, proposals, evidence, tool-box rendering.

## 2. Public surfaces

- `/fb`
- `/form`
- `feedback_record`
- SDK via `getImprovementKit(pi)`

## 3. Side-effect boundaries

- `getImprovementKit(pi)` is side-effect-free.
- Installer registers global Pi surfaces.
- `feedback_record` records only.

## 4. Domain model

- Feedback domains.
- Categories.
- Evidence.
- Candidates/proposals.
- Approval-gated workflow.

## 5. Tool-box rendering

- Generic shell/sections/modes only.
- Extension semantics supplied by consumers.
- Width-safe line blocks.

## 6. Storage

- Default global store.
- Project scope env var.
- JSONL events + projection.

## 7. PAM integration boundary

- PAM may register domain/use surfaces.
- Improvement Kit must not know PAM runtime details.

## 8. Testing

- `bun run typecheck:improvement-kit`
- `bun run test:improvement-kit`
- Targeted package tests.

## 9. Common pitfalls

- Mutating files from feedback/proposal tools.
- Auto-approving proposals.
- Adding PAM-specific semantics.
- Hardcoding domain-specific rendering in toolbox.
