# Terminal Protocol Notes (libvaxis)

Use this file for ANSI/OSC/CSI-level behavior in libvaxis.

## Sequence Definitions

Primary constants live in:

- `libs/libvaxis/src/ctlseqs.zig`

Categories include:

- capability queries (DA, DECRQM, kitty queries)
- screen modes (alt screen, synchronized output)
- mouse and paste modes
- color and cursor control
- OSC8 links and OSC52 clipboard
- kitty graphics sequences

## Capability Negotiation Path

1. `Vaxis.queryTerminalSend(...)` emits query sequences.
2. `Parser.parse(...)` recognizes responses (e.g. `cap_*`, DSR, DECRPM).
3. `Loop.handleEventGeneric(...)` maps responses into `vx.caps` and runtime flags.
4. `Vaxis.enableDetectedFeatures(...)` enables features based on detected capabilities + environment overrides.

Key files:

- `libs/libvaxis/src/Vaxis.zig`
- `libs/libvaxis/src/Parser.zig`
- `libs/libvaxis/src/Loop.zig`

## Feature-Gated Behavior

When documenting or implementing, gate behavior on `vx.caps`:

- kitty keyboard
- kitty graphics
- unicode width mode
- pixel mouse mode
- color scheme updates
- explicit width / scaled text / multi cursor

## Operational Notes

- Querying typically follows alt-screen entry in examples.
- Some behavior is environment-adjusted in `enableDetectedFeatures(...)`.
- ConPTY/workaround paths exist for specific escape handling cases.

## Safe Guidance

- Prefer using libvaxis APIs over manually writing escape sequences.
- Mention exact capability requirements for advanced features.
- When debugging, inspect parser outputs before changing render logic.
