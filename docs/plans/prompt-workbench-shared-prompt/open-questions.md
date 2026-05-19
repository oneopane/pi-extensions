# Open questions

## Naming

1. Should the shared data-only fragment type be called:
   - `PromptFragment`,
   - `PromptMaterialFragment`, or
   - `SharedPromptFragment`?

Current implementation choice: export `PromptMaterialFragment` as the primary name and `PromptFragment` as a compatibility/convenience alias from `@oneopane/shared/prompt`.

2. Should recipe schema version be only:

   ```text
   prompt.recipe.v1
   ```

   or should the implementation also accept:

   ```text
   prompt-workbench.recipe.v1
   ```

   as a migration alias?

Resolved for current implementation: canonical output is `prompt.recipe.v1`; `prompt-workbench.recipe.v1` is accepted as a migration alias with a warning.

## Shared package scope

3. Should `packages/shared/src/prompt/` avoid all Pi/TUI imports even though other shared subpackages use Pi/TUI?

4. Should shared prompt include parser helpers for XML tags, or only transformer contract types?

Recommendation: types only in shared v1; keep parser behavior in Prompt Workbench.

## Recipe parsing and validation

5. Should shared parse YAML directly?

Resolved for current implementation: no for v1. Shared validates parsed objects and JSON strings; Prompt Workbench parses YAML/JSON recipe files and passes parsed objects to shared validation.

6. Should shared know Prompt Workbench's `ImproveOptions`?

Resolved for current implementation: no. Shared validates generic JSON shape. Prompt Workbench validates product-specific option keys/values in its adapter/loader and warns when recipe defaults will be ignored.

7. Should recipe validation unknown primitive params warn or error by default?

Resolved for current implementation: unknown params warn when a primitive declares a closed JSON-schema-ish params object; invalid param object shape/type errors.

## Primitive model

8. How many primitive IDs should be implemented in the initial registry?

Resolved for current implementation: the full generic domain-neutral catalog from the plan is present. Domain-specific primitives remain out of core v1.

9. Are primitives useful enough as metadata/guidance, or do they risk becoming named snippets?

10. How should domain primitive packs work without allowing executable code?

## Materialization

11. Should condition fragments ship in the first materializer slice?

Resolved for current implementation: yes. Data-only `when` conditions are included and tested. Function-valued conditions remain excluded.

12. Should artifact content rendering ship in v1, or should artifact refs initially render metadata only?

Resolved for current implementation: yes, bounded artifact metadata/content rendering is included and tested. Reads require inline content or explicit resolver services; shared still performs no implicit filesystem reads.

13. Should malformed external fragment data throw or return diagnostics?

Resolved for current implementation: malformed top-level fragments and malformed known-kind fragments return diagnostics. `validatePromptFragment()` and `validatePromptCondition()` are exported for parser/loader boundaries, while `materializePrompt()` includes minimal runtime guards as a safety net.

14. Should byte truncation strictly preserve byte limits even if it splits UTF-8 code points?

Resolved for current implementation: byte truncation preserves UTF-8 boundaries and avoids replacement characters. It may return fewer bytes than the requested limit when the limit falls inside a multibyte sequence.

15. Should render manifests be stored anywhere by Prompt Workbench, or only returned in memory initially?

16. What exact fields are included in deterministic hash input?

Current implementation: output hash is over final rendered text; input/options hashes are stable hashes of explicit context fields. `generatedAt` is not populated by the materializer and must not be included in deterministic hash calculations if added by callers later.

## Prompt Workbench migration

17. How should external recipe packs be installed or distributed?

Resolved for Phase 9: the repo contains a current-preset recipe-pack source at `packages/prompt-workbench/recipe-packs/current-presets/`. It is not loaded automatically; users can copy it to `~/.pi/agent/prompt-workbench/recipes/` or point `PROMPT_WORKBENCH_RECIPE_PATHS` at it.

18. Should the repo contain sample recipe packs that are not loaded as built-in runtime data?

Resolved for Phase 9: yes. The current-preset pack is checked in as distribution/migration source but is not a default runtime search path.

19. During migration, if an external recipe collides with a hardcoded command, should legacy or recipe-backed command win?

Resolved through Phase 10: during the interim handoff, hardcoded registrations won while their handlers preferred installed recipes. Final Phase 10 runtime removal deleted the hardcoded domain command map and built-in templates. Domain commands now register only from external recipes; without recipes, only core commands appear.

20. What exact command-collision diagnostics should Phase 8 expose to users?

Resolved for Phase 8 command-map construction:

- `recipe-command-reserved`
- `recipe-command-occupied`
- `recipe-command-duplicate`
- `recipe-command-invalid-namespace`

Open follow-up: decide how much of these diagnostics should be shown in user-facing UI versus tests/logs.

21. Should recipe-generated commands reload dynamically when recipe files change, or only on extension reload?

Current implementation loads recipes during extension startup and when `loadPromptRecipes()` is explicitly called. No watcher/reload behavior exists yet.

22. Should project-local recipe commands appear only for the active cwd?

23. What should the user experience be when hardcoded domain commands are removed and the current preset recipe pack is not installed?

Resolved for Phase 10 minimum UX: only core commands appear. Users install/copy recipe packs or configure `PROMPT_WORKBENCH_RECIPE_PATHS` to restore domain commands. Future UX can add recipe diagnostics/inventory commands.

## PAM relationship

24. Should PAM ever import shared prompt materializer directly, or only shared prompt types/manifests?

25. Should PAM invocation manifests include shared `PromptRenderManifest` as nested provenance?

26. Should shared represent opaque trusted-code refs, or should that wait until a concrete PAM adapter exists?

27. Should any part of PAM's current `PromptFragment` DSL be renamed to avoid confusion with shared fragments?
