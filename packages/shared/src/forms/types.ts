export interface FormUiSchema {
  [key: string]: unknown;
}

export interface SchemaFormOptions {
  title: string;
  schema?: unknown;
  uiSchema?: FormUiSchema;
  initial?: unknown;
  submitLabel?: string;
  mode?: "auto" | "json" | "form";
  fallbackJson?: boolean;
  returnSkeletonWithoutUi?: boolean;
}

export interface FormIssue {
  path: string;
  message: string;
}

export interface FormValidationResult {
  ok: boolean;
  issues: FormIssue[];
}

export type FormResult<T = unknown> =
  | { status: "submitted"; value: T }
  | { status: "cancelled" }
  | { status: "invalid"; issues: FormIssue[] };

export interface WizardStep<TId extends string = string> extends SchemaFormOptions {
  id: TId;
}

export interface WizardOptions<TId extends string = string> {
  steps: WizardStep<TId>[];
}

export type WizardResult<TId extends string = string> = FormResult<Record<TId, unknown>>;
