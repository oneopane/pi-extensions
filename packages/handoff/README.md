# @oneopane/handoff

Pi extension for creating variant-aware handoff prompts and moving them into fresh linked sessions.

## Commands

```bash
/handoff <goal>
/handoff <variant> <goal>
/handoff:general <goal>
/handoff:rfc <goal>
/handoff:implementation <goal>
/handoff:research <goal>
/handoff:debug <goal>
/handoff:review <goal>
/handoff:test <goal>
```

Generic `/handoff` always asks you to choose a variant. Use `--variant <variant>` or a direct command such as `/handoff:rfc` to skip the selector.

Variants are defined in `variants.ts`; argument parsing lives in `args.ts`; prompt assembly lives in `prompt.ts`.

## Delivery modes

- Default: generate prompt, let the user edit it, create a linked new session, and place the prompt in the editor.
- `--send`: create a linked new session and submit the prompt immediately.
- `--no-edit`: skip the edit step.
- `--edit`: force the edit step, including with `--send`.

## Reference design notes

This package borrows the session-transfer objective from `pi-handoff`, but uses Pi's direct model completion APIs and serialized session context so the current session is not polluted with an extra handoff-generation turn. It follows Pi's documented `ctx.newSession({ parentSession, setup, withSession })` pattern and uses only replacement-session context after the session switch.
