# Plugins and Build Integration

Use this file when the task is about how Typst extends functionality beyond plain document code: packages, WebAssembly plugins, diagram integrations, or how external tooling should fit around `typst compile`.

## Core model

- A Typst package is reusable Typst code plus optional assets and plugin files, exposed through `#import`.
- A Typst plugin is a WebAssembly module loaded with `plugin(...)` and usually wrapped by a package with a more idiomatic API.
- Package code is the author-facing layer; plugin code is the low-level computation layer.
- Typical architecture is: document -> Typst package -> WASM plugin -> bytes back into Typst content.

## What packages are good for

- templates, document wrappers, show or set rule bundles
- reusable components and helper functions
- metadata-driven rendering conventions
- diagram or visualization wrappers around a plugin

## What plugins are good for

- deterministic parsing or rendering of custom DSLs
- diagram generation that returns SVG or other renderable bytes
- domain-specific transformations that should run inside Typst compilation

## Plugin boundaries

- Typst plugins are sandboxed WebAssembly modules, not shell hooks.
- Plugins cannot rely on arbitrary filesystem access, network access, or spawning external commands.
- Plugins must behave like pure functions; Typst may cache results or call them from multiple threads.
- The plugin interface is low-level: byte buffers in, byte buffers out.

## Build-system guidance

- Typst itself does not provide a general shell-escape or arbitrary external-command hook during compile.
- If the work needs external tooling, wrap Typst with a build script, task runner, or watch pipeline.
- Prefer Typst-native package or plugin solutions first when they are good enough.
- Fall back to external prebuild steps when exact feature parity or heavy orchestration is required.

## Diagram integration pattern

- For native-feeling diagram support, prefer a Typst package backed by a WASM plugin.
- Mermaid support can exist this way because the package wraps a WASM renderer behind functions such as `#mermaid(...)`.
- If a package is missing required Mermaid features, use an external pre-render step and include the generated SVG or PDF as an asset.

## Language guidance for custom plugins

- Rust is the default easiest choice for Typst plugins.
- Zig is a strong option when low-level control and small self-contained WASM output matter.
- Normal TypeScript does not directly compile into the kind of Typst plugin you usually want; TypeScript is better for surrounding tooling.
- A good split is: Zig or Rust for the plugin, Typst for the package wrapper, TypeScript for indexing, validation, HTML explorers, or orchestration.

## Practical decision rules

- Use plain Typst package code when the task is mostly document structure or styling.
- Use a WASM plugin when the task requires custom deterministic computation inside compilation.
- Use external tooling when the task needs shell commands, corpus-wide indexing, or heavyweight preprocessing.
- Do not recommend a custom plugin when an existing package already solves the problem adequately.
