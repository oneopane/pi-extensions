# Open questions

## Blocking or near-blocking

1. Should the initial implementation expose both `@oneopane/shared/prompt` and `@oneopane/shared/prompt/context`?
   - Recommendation: yes, both.

2. Should context bundles become a new `PromptMaterialFragment` kind?
   - Recommendation: no for v1. Compose via `PromptArtifactRef` type `context` first.

3. Should Pi adapter helpers live under `prompt/context` or `src/pi`?
   - Recommendation: `prompt/context/pi-adapters.ts` for discoverability, but keep helpers pure and side-effect free.

## Non-blocking

1. Default renderer: XML-like or Markdown?
   - Recommendation: XML-like default, Markdown optional.

2. Should v1 support images/binary artifacts?
   - Recommendation: metadata only in v1; text/file slices first.

3. Freshness validation timing?
   - Recommendation: record build-time hashes; optionally revalidate at send time when caller supplies services.

4. Should symlinks outside root be allowed?
   - Recommendation: deny by default; allow with explicit policy.

5. Should redaction be built into v1?
   - Recommendation: include a redaction hook in options, but do not ship domain-specific redactors.

6. Prompt Workbench migration timing?
   - Recommendation: after shared API stabilizes and tests prove compatibility.

7. Should generated timestamps appear in bundle manifests?
   - Recommendation: allowed as non-deterministic metadata excluded from stable hashes.
