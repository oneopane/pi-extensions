# Input Pipeline

## Byte Stream to App Event

1. TTY read path (`tty.zig`)
2. Parse bytes with `Parser.parse(...)` (`Parser.zig`)
3. Receive internal `event.Event` variants (`event.zig`)
4. Forward via `Loop.handleEventGeneric(...)` (`Loop.zig`)
5. Post typed app event into `Queue(T, 512)`

## Parser Result Semantics

`Parser.parse(...)` returns:

- `event: ?Event`
- `n: usize`

Interpretation:

- `n == 0`: incomplete sequence, keep buffering.
- `n > 0 && event == null`: consumed unknown/ignored sequence.
- `n > 0 && event != null`: handle emitted event.

## Event Families

From `libs/libvaxis/src/event.zig`:

- key: `key_press`, `key_release`
- mouse: `mouse`, `mouse_leave`
- focus: `focus_in`, `focus_out`
- paste: `paste_start`, `paste_end`, `paste`
- color/reporting: `color_report`, `color_scheme`
- geometry: `winsize`
- capability notifications: `cap_*`

## Capability Handling

`Loop.handleEventGeneric(...)` maps parser events into `vx.caps` and runtime state.
This includes both `cap_*` events and query-phase key-response handling (explicit width and scaled text).
This is critical for:

- kitty keyboard
- kitty graphics
- unicode width mode
- explicit width / scaled text detection
- pixel mouse
- color scheme updates
- in-band resize behavior

## Lifetime and Ownership

- `Key.text` is transient; loop uses `GraphemeCache` to stabilize short-lived slices.
- If app persists text, copy it.
- OSC52 paste payload is allocated via `paste_allocator` when parsed.
- If your app event union includes `.paste`, your app owns and must free it.
- If `.paste` is absent, loop frees it on your behalf.

## Event Type Shaping

Loop forwards only fields present in your app event union (`@hasField` checks).
If a field is absent, that event is dropped.
