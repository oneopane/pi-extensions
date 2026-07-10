# literature-axi

AXI-style Pi tools for scholarly literature discovery, arXiv HTML reading, and source-file inspection.

## Tools

- `literature_search` searches and de-duplicates metadata from:
  - arXiv
  - Semantic Scholar
  - OpenAlex
  - Crossref
- `literature_paper` looks up one paper by DOI, arXiv ID, Semantic Scholar paperId, OpenAlex work ID, or Crossref DOI.
- `literature_read` reads arXiv papers through official arXiv HTML with ar5iv fallback. Modes: `outline`, `sections`, `section`, `search`, and `full`.
- `literature_bib` generates BibTeX entries from fetched metadata for one or more identifiers, and can optionally insert non-duplicates into a project `refs.bib`.
- `literature_source` downloads arXiv source into a fresh temp directory under `/tmp/pi-literature-axi` and safely extracts it when possible.

Google Scholar is intentionally not scraped directly. If needed later, add it only through an explicitly configured compliant provider.

`literature_bib` is read-only by default. With `write:true`, it will only write to an existing root `refs.bib`, to an explicit safe project-relative `refPath`, or to the safe project-relative path configured in `.literature-axi.json`:

```json
{ "refsBibPath": "docs/refs.bib" }
```

Before writing, it checks likely collisions by BibTeX key, DOI, arXiv eprint, and normalized title. Colliding entries are skipped. Inserted entries are sorted with existing entries by first author surname, then title/key.

`literature_source` never executes TeX or scripts. Extraction rejects path traversal and link entries before unpacking, and output is bounded by `maxBytes` and `maxFiles`.

## Configuration

Optional environment variables:

- `PI_LITERATURE_AXI_SEMANTIC_SCHOLAR_API_KEY` or `SEMANTIC_SCHOLAR_API_KEY`
- `PI_LITERATURE_AXI_OPENALEX_MAILTO`
- `PI_LITERATURE_AXI_CROSSREF_MAILTO`
- `PI_LITERATURE_AXI_USER_AGENT`

## Examples

```ts
literature_search({ query: "agent memory architectures", limit: 10 })
literature_search({ query: "retrieval augmented generation", sources: ["semantic_scholar", "openalex"], yearFrom: 2023, sort: "citations" })
literature_paper({ id: "2301.00001", idType: "arxiv" })
literature_paper({ id: "10.1145/nnnnnnn.nnnnnnn", idType: "doi" })
literature_read({ id: "1706.03762", idType: "arxiv", mode: "sections" })
literature_read({ id: "1706.03762", idType: "arxiv", mode: "section", heading: "3 Model Architecture" })
literature_read({ id: "1706.03762", idType: "arxiv", mode: "search", query: "multi-head attention" })
literature_bib({ id: "1706.03762", idType: "arxiv" })
literature_bib({ ids: ["1706.03762", "10.5555/example"] })
literature_bib({ id: "1706.03762", idType: "arxiv", write: true })
literature_bib({ id: "1706.03762", idType: "arxiv", write: true, refPath: "docs/refs.bib" })
literature_source({ id: "1706.03762", idType: "arxiv" })
```

## Validation

```bash
cd packages/literature-axi && bun run typecheck
cd packages/literature-axi && bun run test
bun run typecheck:shared
bun run test:shared
```
