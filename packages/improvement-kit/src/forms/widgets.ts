import type { SchemaFormOptions } from "./types";

export interface WidgetCapability {
  kind: "json-editor" | "generated-form-placeholder";
  supported: boolean;
  note?: string;
}

export function widgetCapabilities(_options: SchemaFormOptions = { title: "Form" }): WidgetCapability[] {
  return [
    { kind: "json-editor", supported: true, note: "Stable fallback for all schemas." },
    { kind: "generated-form-placeholder", supported: false, note: "Rich TUI widgets are planned; mode=form currently falls back to JSON editor." }
  ];
}

export function formModeWarning(options: SchemaFormOptions): string | undefined {
  return options.mode === "form" ? "Rich generated form widgets are not implemented yet; using JSON editor fallback." : undefined;
}
