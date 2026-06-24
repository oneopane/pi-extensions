# AXI-Informed Pi Tool Design

Date: 2026-06-24

This document generalizes the AXI design guidance originally written for Obsidian into repo-wide guidance for Pi extensions. AXI here means designing agent-facing tools around low-turn, low-token, high-success workflows rather than exposing raw CLIs directly.

## Principles

1. **Intent-based tools over command mirrors.** Prefer a small set of typed tools with broad modes instead of one tool per CLI command.
2. **Combined operations.** Return the context agents usually need next instead of forcing several follow-up calls.
3. **Compact default output.** Default to concise summaries and tables, with structured `details` for machine use.
4. **Bounded output and escape hatches.** Use limits, previews, counts, truncation markers, `maxChars`, and `full` flags.
5. **Definitive empty states.** Return explicit `0 results` rows instead of blank output.
6. **Structured validation.** Validate paths, modes, and parameters before invoking underlying tools; return actionable errors.
7. **Contextual next steps.** Include 1-3 relevant follow-up tool calls, not exhaustive help.
8. **Safety by capability.** Read/query/report tools should be easy and safe; mutation tools require explicit intent and stronger guards.
9. **Prefer typed replacements for shell access.** If agents need common shell workflows, provide AXI tools that preserve useful power while bounding output and enforcing safety.
10. **Reusable headless cores.** Put generic logic in shared packages; keep Pi registration and product-specific guidance in extension packages.

## Output Contract Pattern

Prefer text shaped like:

```text
search:
  query: runtime
  total: 42
  files: 9
items[10]{path,line,preview}:
  Docs/Runtime.md,12,"runtime overview..."
next[2]:
  read({path:"Docs/Runtime.md"})
  report({kind:"page_context",path:"Docs/Runtime.md"})
```

And structured details shaped like:

```ts
{
  kind: "search",
  total: 42,
  files: 9,
  items: [{ path: "Docs/Runtime.md", line: 12, preview: "..." }],
  truncated: true
}
```

## Search Tools

Search is a common case where raw shell is powerful but unsafe/noisy. AXI search tools should:

- accept safe scoped paths rather than arbitrary shell strings;
- support literal and regex modes explicitly;
- return bounded `{path,line,preview}` rows;
- include total match and file counts;
- avoid logging full result bodies in telemetry;
- provide next-step suggestions for narrowing or reading matched files;
- use shared reusable search cores where multiple extensions need the same behavior.

## Integration Guidance

- Domain extensions such as Obsidian should expose domain-native query/report tools.
- Generic extensions such as `fs-axi` can provide reusable filesystem search, inventory, and inspection capability for non-domain repositories.
- When a safe AXI replacement exists, domain filters may block equivalent shell commands that touch protected resources.
