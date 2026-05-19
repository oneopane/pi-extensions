export interface FormUiSchema {
  [key: string]: unknown;
}

export type SchemaKind = "auto" | "zod" | "json-schema-compat";

export interface FormValidator {
  validate(value: unknown): FormValidationResult;
  defaultValue?(): unknown;
}

export interface SchemaFormOptions {
  title: string;
  schema?: unknown;
  schemaKind?: SchemaKind;
  uiSchema?: FormUiSchema;
  initial?: unknown;
  submitLabel?: string;
  mode?: "auto" | "json" | "form";
  preferredRenderer?: "auto" | "json" | "tui" | "rpc" | "headless";
  fallbackJson?: boolean;
  retryOnInvalid?: boolean | { maxAttempts?: number; showIssues?: boolean };
  noUiBehavior?: "cancel" | "submit-initial" | "submit-skeleton" | "error";
  returnSkeletonWithoutUi?: boolean;
  validator?: FormValidator;
}

export interface FormIssue {
  path: string;
  message: string;
  code?: string;
  source?: "zod" | "json-schema-compat" | "form";
}

export interface FormValidationResult {
  ok: boolean;
  issues: FormIssue[];
}

export type MaybePromise<T> = T | Promise<T>;

export type FormResult<T = unknown> =
  | { status: "submitted"; value: T }
  | { status: "cancelled" }
  | { status: "invalid"; issues: FormIssue[] };

export interface FormCapabilities {
  jsonFallback: boolean;
  generatedFields: boolean;
  unsupportedReasons?: string[];
}

export interface CompiledForm {
  title: string;
  root: FormField;
  initialValue: unknown;
  validator: FormValidator;
  capabilities: FormCapabilities;
}

export type FormField =
  | ObjectFormField
  | ArrayFormField
  | PrimitiveFormField
  | EnumFormField
  | LiteralFormField
  | JsonFormField;

export interface BaseFormField {
  kind: string;
  path: string;
  key?: string;
  label: string;
  description?: string;
  required?: boolean;
  readonly?: boolean;
  hidden?: boolean;
  ui?: unknown;
  nullable?: boolean;
  defaulted?: boolean;
  unknownKeys?: "strip" | "passthrough" | "strict";
}

export interface ObjectFormField extends BaseFormField {
  kind: "object";
  fields: FormField[];
}

export interface ArrayFormField extends BaseFormField {
  kind: "array";
  item?: FormField;
}

export interface PrimitiveFormField extends BaseFormField {
  kind: "string" | "number" | "integer" | "boolean";
  defaultValue?: unknown;
}

export interface EnumFormField extends BaseFormField {
  kind: "enum";
  options: Array<{ label: string; value: unknown; description?: string }>;
}

export interface LiteralFormField extends BaseFormField {
  kind: "literal";
  value: unknown;
}

export interface JsonFormField extends BaseFormField {
  kind: "json";
  reason: string;
  schema?: unknown;
}

export interface WizardStep<TId extends string = string> extends SchemaFormOptions {
  id: TId;
}

export interface WizardOptions<TId extends string = string> {
  steps: WizardStep<TId>[];
}

export type WizardResult<TId extends string = string> = FormResult<Record<TId, unknown>>;
