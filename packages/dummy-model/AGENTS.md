# AGENTS.md


## 1. Package role

- Deterministic provider/model for Pi extension tests.

## 2. Public identity

- provider: `dummy`
- model: `rulebot`
- API id: `dummy-rule-stream`

## 3. Load policy

- Not auto-loaded from root.
- Load explicitly with `-e ./packages/dummy-model/index.ts`.

## 4. Rule files

- Format.
- First-match-wins.
- Match predicates.
- Response actions.
- Multi-turn patterns.

## 5. Fixture conventions

- Shared fixtures in package.
- Extension-specific fixtures under that extension’s test tree.
- Avoid volatile assertions.

## 6. CLI examples

- JSON mode.
- RPC mode.
- With extension under test.

## 7. SDK usage

- Resource loader.
- Model registry.
- Session prompt.

## 8. Testing

- `bun run typecheck:dummy-model`
- `bun run test:dummy-model`
- `bun run test:dummy-model:cli` only when `pi` available.

## 9. Common pitfalls

- Missing explicit `stopReason`.
- Repeated first-turn tool call.
- Forgetting `--no-extensions`.
- Depending on global Pi config.
