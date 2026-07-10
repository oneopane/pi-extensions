# Performance Playbook

## High-Impact Practices

1. Avoid unnecessary full refreshes (`queueRefresh`).
2. Skip draw/render when app state is unchanged.
3. Keep render path allocation-light in steady state.
4. Precompute/stabilize widths for frequent text where safe.
5. Batch output through tty writer; avoid fragmented writes in app code.

## Render-Specific Notes

- libvaxis already diff-renders current vs previous frame.
- redraw churn still increases output bytes and sequence churn.
- cursor/style/link changes can dominate output if toggled excessively.

## Measure, Do Not Guess

Use bench harness:

- `libs/libvaxis/bench/bench.zig`
- command: `zig build bench -- <iterations>` from `libs/libvaxis`

Inspect:

- ns/frame
- total bytes
- bytes/frame
- idle vs dirty frame deltas

## Memory Stability

- ensure resize events are not accidentally triggered repeatedly
- keep app state allocations outside tight frame loops
- copy transient event slices only when needed
