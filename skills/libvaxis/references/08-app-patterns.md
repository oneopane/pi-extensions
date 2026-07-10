# App Patterns for Low-Level libvaxis

## Recommended Architecture

- Keep a single mutable `AppState` on main thread.
- Implement an event reducer:
  - `handleEvent(state, event) -> { dirty, quit }`
- Implement a renderer:
  - `draw(state, vx.window())`
- Keep background tasks isolated and post app-specific events via `loop.postEvent(...)`.

## Redraw Policy

Use an explicit `dirty` flag:

- set dirty on state-changing input/events
- skip draw/render when not dirty
- use `vx.queueRefresh()` only when full repaint is needed

## Window Composition

- Build window tree each frame from `vx.window()`.
- Use `child(...)` for clipping and logical layout.
- Avoid storing `Window` across frames/resizes.

## Input Dispatch

- Handle critical global shortcuts first (quit, refresh).
- Route remaining keys/mouse to focused region state.
- Normalize command mapping with `key.matches(...)`.

## Event Queue and Backpressure

- `Loop(T)` uses a bounded `Queue(T, 512)`.
- `loop.postEvent(...)` is blocking when the queue is full.
- `loop.tryPostEvent(...)` drops on saturation (`false`) and can be safer for non-critical bursty producers.
- Keep producer rates bounded and prefer coalesced app events for high-frequency signals.

## State and Memory

- Store durable app strings/collections in app-owned memory.
- Treat event payload text as transient.
- Keep render allocation-free in steady state when possible.
