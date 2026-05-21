/** Shared helpers for final structured-output capture. These utilities validate provider tool calls and optional assistant-text JSON fallback; fallback-parsed text is never executed as a tool. */
export * from "./types";
export * from "./tool-choice";
export * from "./assistant-message";
export * from "./json-extraction";
export * from "./validation";
export * from "./resolve";
export * from "./adapters/types";
export * from "./adapters/codex-responses";
export * from "./adapters/registry";
