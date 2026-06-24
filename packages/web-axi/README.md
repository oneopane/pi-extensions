# web-axi

AXI-style Pi tools for safe, bounded public web workflows.

## Tools

- `web_search` — provider-backed search summary. By default it returns a deterministic unconfigured state. For deterministic/static results, set `PI_WEB_AXI_SEARCH_RESULTS_JSON` or `PI_WEB_AXI_SEARCH_RESULTS_FILE` to JSON shaped like `{ "items": [{ "title", "url", "snippet" }] }`.
- `web_read` — fetch and extract readable text from a public `http(s)` URL with SSRF guards, redirect checks, timeout/byte/character caps, and source references.
- `web_crawl` — conservative same-origin/path crawl built on `web_read`, bounded by `maxPages` and `maxDepth` with basic robots.txt handling.

## Safety

`web-axi` rejects localhost, private, link-local, internal, and credential-bearing URLs. It does not support auth, cookies, custom sensitive headers, or local process HTTP checks.
