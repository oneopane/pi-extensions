# AGENTS.md

## Role

`web-axi` registers read-only Pi tools for bounded public web workflows: `web_search`, `web_read`, and `web_crawl`.

## Boundaries

- Keep reusable URL safety, fetching, extraction, search provider, and crawl logic in `packages/shared/src/web-axi`.
- This package owns Pi registration, prompt guidance, and package docs only.
- Do not add authenticated web access, cookies, custom sensitive headers, localhost/private-network reads, or mutation behavior.
- Distinguish public web reads from process/local HTTP checks; leave localhost/private targets to process-specific tooling.

## Validation

```bash
cd packages/web-axi && bun run typecheck
cd packages/web-axi && bun run test
```
