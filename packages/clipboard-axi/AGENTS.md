# AGENTS.md

## Role

`clipboard-axi` registers a compact, write-only Pi tool for placing explicit user-requested text on the local system clipboard.

## Boundaries

- Do not add clipboard read support here without a separate explicit design review; clipboard reads may expose secrets.
- Keep the tool text-only. Do not support files, images, HTML/rich clipboard formats, or arbitrary shell commands.
- Use only for explicit user intent such as “copy this” or “put it on my clipboard”.
- Keep outputs bounded and include only a preview of copied content.

## Validation

```bash
cd packages/clipboard-axi && bun run typecheck
```
