# Render Pipeline

## Data Model

- Current frame: `Screen` (`libs/libvaxis/src/Screen.zig`)
- Previous frame: `InternalScreen` (`libs/libvaxis/src/InternalScreen.zig`)
- Cells: `Cell` (`libs/libvaxis/src/Cell.zig`)

`Vaxis.render(...)` in `libs/libvaxis/src/Vaxis.zig` diff-compares current cells vs previous cells and emits diff-driven cell updates plus required terminal state/control-sequence updates.

## Frame Process

1. Check fast-path render triggers (refresh flag, cursor shape/visibility/position changes, mouse shape changes).
2. Discover cell diffs while scanning cells; if output begins, start synchronized output mode and finish with sync reset.
3. For each scanned cell, compute width semantics (`gwidth` fallback if width unset).
4. Skip unchanged cells unless forced refresh.
5. Emit style/link/image/character changes.
6. Restore cursor state and terminal metadata.
7. Flush writer.

## Style and Sequence Emission

Render minimizes escape churn by tracking prior style/link state.
It emits only deltas for:

- fg/bg/ul colors
- underline style
- bold/dim/italic/blink/reverse/invisible/strikethrough
- OSC8 hyperlinks
- cursor shape and mouse shape

## Width Semantics

Cell width uses:

- explicit `cell.char.width` if provided and non-zero
- otherwise runtime width method (`vx.caps.unicode`, `gwidth`)

Incorrect width assumptions can cause skipped/overdraw artifacts.

## Image Path

If `cell.image` is present and kitty graphics capability is available, render emits placement commands with configured offsets/clip/size/z-index.

## Important Invariants

- `screen.buf.len == width * height`
- `screen.buf.len == screen_last.buf.len`
- resizes must rebuild both buffers via `vx.resize(...)`
