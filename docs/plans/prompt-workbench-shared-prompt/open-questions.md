# Open questions

## Naming

1. Should the shared data-only fragment type be called:
   - `PromptFragment`,
   - `PromptMaterialFragment`, or
   - `SharedPromptFragment`?

2. Should recipe schema version be only:

   ```text
   prompt.recipe.v1
   ```

   or should the implementation also accept:

   ```text
   prompt-workbench.recipe.v1
   ```

   as a migration alias?

## Shared package scope

3. Should `packages/shared/src/prompt/` avoid all Pi/TUI imports even though other shared subpackages use Pi/TUI?

4. Should shared prompt include parser helpers for XML tags, or only transformer contract types?

Recommendation: types only in shared v1; keep parser behavior in Prompt Workbench.

## Recipe parsing and validation

5. Should shared parse YAML directly?

Recommendation: no for v1. Prompt Workbench parses YAML/JSON files and passes parsed objects to shared validation.

6. Should shared know Prompt Workbench's `ImproveOptions`?

Recommendation: no. Shared validates generic JSON shape. Prompt Workbench validates product-specific option keys/values.

7. Should recipe validation unknown primitive params warn or error by default?

## Primitive model

8. How many primitive IDs should be implemented in the initial registry?

9. Are primitives useful enough as metadata/guidance, or do they risk becoming named snippets?

10. How should domain primitive packs work without allowing executable code?

## Materialization

11. Should condition fragments ship in the first materializer slice?

12. Should artifact content rendering ship in v1, or should artifact refs initially render metadata only?

13. Should render manifests be stored anywhere by Prompt Workbench, or only returned in memory initially?

14. What exact fields are included in deterministic hash input?

## Prompt Workbench migration

15. How should external recipe packs be installed or distributed?

16. Should the repo contain sample recipe packs that are not loaded as built-in runtime data?

17. During migration, if an external recipe collides with a hardcoded command, should legacy or recipe-backed command win?

18. Should recipe-generated commands reload dynamically when recipe files change, or only on extension reload?

19. Should project-local recipe commands appear only for the active cwd?

## PAM relationship

20. Should PAM ever import shared prompt materializer directly, or only shared prompt types/manifests?

21. Should PAM invocation manifests include shared `PromptRenderManifest` as nested provenance?

22. Should shared represent opaque trusted-code refs, or should that wait until a concrete PAM adapter exists?

23. Should any part of PAM's current `PromptFragment` DSL be renamed to avoid confusion with shared fragments?
