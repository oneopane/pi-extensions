# AGENTS.md

> Purpose: instructions for shared primitives.


## 1. Package role

- Headless reusable utilities for Pi extensions.
- No extension registration.

## 2. Major areas

- Pi session index.
- Forms.
- Improvement-related shared types/utilities.
- Prompt helpers.
- Storage helpers.
- Structured output.
- Toolbox primitives if applicable.

## 3. Dependency rules

- Must not depend on extension packages.
- Keep APIs generic.
- Avoid Pi runtime side effects at import time.

## 4. Session index conventions

- Pi session files are canonical.
- Index is rebuildable/non-authoritative.
- Store derived metadata, annotations, links.

## 5. Testing

- `bun run typecheck:shared`
- `bun run test:shared`
- Package-local targeted tests.

## 6. Common pitfalls

- Accidentally registering Pi commands/tools.
- Adding package-specific semantics.
- Making index authoritative.
