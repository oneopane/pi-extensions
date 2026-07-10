# AGENTS.md

## Role

`literature-axi` registers Pi tools for compact scholarly literature workflows across arXiv, Semantic Scholar, OpenAlex, and Crossref, plus bounded arXiv HTML/source reading.

## Boundaries

- Keep reusable provider fetching, parsing, normalization, de-duplication, and rendering in `packages/shared/src/literature-axi`.
- This package owns Pi tool registration, prompt guidance, and package docs only.
- Do not scrape Google Scholar directly; only add Google Scholar coverage through an explicit user-configured compliant provider.
- Keep outputs bounded and metadata-focused; avoid downloading PDFs or returning unbounded abstracts/full paper text by default.
- Network access is limited to public scholarly metadata APIs and arXiv/ar5iv HTML/source endpoints.
- Source downloads may write only to fresh temp directories outside the repo and must never execute TeX or scripts.
- Source extraction must guard against path traversal, link entries, oversized archives, and unbounded file inventories.

## Validation

```bash
cd packages/literature-axi && bun run typecheck
cd packages/literature-axi && bun run test
bun run typecheck:shared
bun run test:shared
```
