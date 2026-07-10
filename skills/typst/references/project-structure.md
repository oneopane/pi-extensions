# Project Structure

## Recommended layout

```text
project/
|- src/
|  |- main.typ
|  |- template.typ
|  |- sections/
|  `- bibliography.bib
|- assets/
|  |- images/
|  `- fonts/
`- build/
```

Adjust to the existing repo; do not force this structure onto a small document.

## Working rules

- Find one clear entrypoint such as `main.typ` or `src/main.typ` before editing.
- Keep reusable page setup, style defaults, and helper functions in one template or module file when the document is more than trivial.
- Keep large prose sections, images, and bibliography files in predictable locations.
- Keep output artifacts out of source directories when the project is non-trivial.
- Prefer small, obvious refactors over reorganizing the whole project tree.

## Refactor triggers

Refactor structure when you see:

- repeated formatting patterns across sections
- mixed content and style logic in one large file
- duplicated page setup or duplicated helper functions
- hardcoded numbering, repeated figure/table captions, or repeated citation boilerplate
- asset and bibliography paths that are hard to reason about

## Safe refactor pattern

1. Identify the entrypoint and compile once.
2. Extract repeated styling or helper logic into one shared file.
3. Update imports/includes one step at a time.
4. Recompile after each structural change.
5. Stop once the document is easier to maintain; do not keep reorganizing for its own sake.
