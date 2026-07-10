# Sharp Edges and Safe Defaults

## Sharp Edges

1. Ignoring winsize
   - Symptom: broken draw bounds or stale buffers after terminal resize.
2. Misunderstanding event field shaping
   - Events not present in app union are silently not forwarded.
3. Holding transient text
   - `Key.text` lifetime may be shorter than app assumes.
4. Treating PTY widget internals as core low-level test harness
   - PTY path is specialized for terminal widget internals.
5. Width mismatch bugs
   - wrong grapheme width assumptions cause overlap/skip artifacts.
6. Assuming every terminal capability exists
   - features depend on negotiated caps and environment workarounds.

## Safe Defaults

- Always implement `.winsize => vx.resize(...)`.
- Always run `queryTerminal` in interactive terminal apps.
- Treat `Key.text` and similar payload slices as ephemeral; copy before storing.
- Recreate windows each frame.
- Use `win.gwidth(...)` / `gwidth.gwidth(...)` for layout-sensitive text.
- Mention cap-gated behavior when documenting images, scaled text, explicit width, pixel mouse.

## Correctness Checklist

- lifecycle order is valid
- terminal reset path is preserved on exit
- feature usage is cap-aware
- ownership/lifetime semantics are explicit
