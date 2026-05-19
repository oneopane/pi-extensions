# Zod-only shared forms system design

Source: PAM `oracle` consultation (`run-05a9af0d-8bc3-4e80-ae0c-e4d376c71e3c`) plus review of `packages/shared/src/forms/` and Pi TUI/extension docs.

## 1. Goals

- Keep the existing `collectSchemaInput()` and `runWizard()` APIs usable during migration.
- Make **Zod the only first-class schema system** for the forms layer.
- Treat arbitrary JSON-schema-like objects, including current compatibility inputs, as legacy/fallback only.
- Preserve the JSON editor as the stable fallback renderer.
- Add a path to rich Pi TUI generated forms using documented `ctx.ui.custom()` patterns.
- Support invalid-input retry.
- Improve wizard UX without forcing persistence.
- Avoid coupling core shared form logic directly to Pi TUI internals.

## 2. Non-goals

- Do not support TypeBox as a first-class forms schema system.
- Do not implement a complete JSON Schema renderer.
- Do not make `packages/shared/src/forms` a full web-style form framework.
- Do not persist wizard state automatically.
- Do not require generated TUI forms in RPC/headless modes immediately.

---

## 3. Recommended package/module boundaries

### Keep core form logic in `packages/shared/src/forms`

Suggested future structure:

```txt
packages/shared/src/forms/
  index.ts
  types.ts

  schema/
    source.ts          # Zod schema source and legacy JSON compatibility source
    introspect.ts      # Zod -> normalized form metadata/field model
    defaults.ts        # Zod-based default/skeleton generation
    validation.ts      # Zod canonical validation and legacy compatibility validation

  model/
    fieldModel.ts      # schema -> field tree IR
    paths.ts           # $.foo[0] path helpers
    issues.ts          # issue normalization/formatting

  renderers/
    renderer.ts        # renderer interface
    jsonEditor.ts      # current ctx.ui.editor renderer
    headless.ts        # no-UI behavior

  collect.ts
  wizard.ts
  schemaFormView.ts
  widgets.ts
```

### Put Pi TUI-specific generated rendering in an adapter layer

Recommended location options:

```txt
packages/shared/src/pi/forms/tuiFormRenderer.ts
```

or, if this should remain PAM-specific initially:

```txt
packages/pam/src/ui/forms/tuiFormRenderer.ts
```

Recommendation: start with the generated TUI renderer in a Pi/PAM-specific layer, not the core `forms/` directory.

Reason: current shared forms only duck-type `ctx.ui.editor`; importing `@earendil-works/pi-tui` directly would make the shared package terminal-runtime-specific.

The core boundary should be renderer-oriented:

```ts
export interface FormRenderer {
  kind: string;
  supports(form: CompiledForm, ctx: unknown): FormSupportResult;
  collect<T>(ctx: unknown, form: CompiledForm, options: SchemaFormOptions): Promise<FormResult<T>>;
}
```

Then a Pi adapter can register or be selected when available.

---

## 4. Public API shape

### Preserve existing API initially

Keep:

```ts
collectSchemaInput<T>(ctx, options): Promise<FormResult<T>>
runWizard(ctx, options): Promise<WizardResult>
jsonSkeletonFromSchema(schema)
schemaFormUsesFallback(schema)
validateSchemaValue(schema, value)
```

But treat JSON-schema-named helpers as compatibility APIs. New implementation should introduce Zod-native names and eventually deprecate the old JSON-schema-oriented names.

### Add Zod-only schema source hints

```ts
type SchemaKind = "auto" | "zod" | "json-schema-compat";

interface SchemaFormOptions {
  title: string;

  /** First-class schema path. Prefer Zod schemas. */
  schema?: unknown;
  schemaKind?: SchemaKind;

  uiSchema?: FormUiSchema;
  initial?: unknown;

  mode?: "auto" | "json" | "form";
  preferredRenderer?: "auto" | "json" | "tui" | "rpc" | "headless";

  submitLabel?: string;
  fallbackJson?: boolean;

  retryOnInvalid?: boolean | {
    maxAttempts?: number;
    showIssues?: boolean;
  };

  noUiBehavior?: "cancel" | "submit-initial" | "submit-skeleton" | "error";

  /**
   * Legacy compatibility.
   * Deprecated in favor of noUiBehavior.
   */
  returnSkeletonWithoutUi?: boolean;
}
```

### Add validator override escape hatch

Useful for advanced Zod effects, cross-field checks, or temporary compatibility callers:

```ts
interface SchemaFormOptions {
  validator?: FormValidator;
}

interface FormValidator {
  validate(value: unknown): FormValidationResult;
  defaultValue?(): unknown;
}
```

---

## 5. Schema source model: Zod only

Recommended model:

```ts
type FormSchemaSource =
  | { kind: "zod"; schema: unknown }
  | { kind: "json-schema-compat"; schema: unknown };
```

`schemaKind: "auto"` should try detection:

- Zod: object has `safeParse`, `_def`, or a supported Zod marker.
- Otherwise: legacy JSON-schema compatibility path.

Important principle: **Zod validation is canonical**. The form system should not reimplement Zod validation semantics.

So:

- Zod schema → `schema.safeParse(value)`
- JSON compatibility schema → current lightweight validation or compatibility-only validator

Legacy JSON-schema-like support exists to keep current callers working, not as the long-term design center.

---

## 6. Canonical validation strategy

### Current issue

`validateSchemaValue()` is a limited JSON Schema validator. It can miss constraints that Zod can express:

- string length
- regex
- numeric min/max
- object strictness
- discriminated unions
- refinements
- transforms
- nullable/optional/default semantics
- cross-field validation via `refine`/`superRefine`

### Recommendation

Split validation into two layers.

#### 1. UI/preflight validation

Used for field-level hints and basic checks:

```ts
validateField(field, value)
```

This can be lightweight and renderer-friendly.

#### 2. Canonical submit validation

Runs before returning `submitted`:

```ts
canonicalValidator.validate(value)
```

For first-class forms this must call Zod. `collectSchemaInput()` should only return:

```ts
{ status: "submitted", value }
```

after Zod validation succeeds.

### Issue normalization

Normalize Zod and compatibility errors into:

```ts
interface FormIssue {
  path: string;      // "$.input.foo[0]"
  message: string;
  code?: string;
  source?: "zod" | "json-schema-compat" | "form";
}
```

---

## 7. Field IR design

Introduce a schema-independent form model.

```ts
interface CompiledForm {
  title: string;
  root: FormField;
  initialValue: unknown;
  validator: FormValidator;
  capabilities: FormCapabilities;
}
```

Field model:

```ts
type FormField =
  | ObjectField
  | ArrayField
  | StringField
  | NumberField
  | BooleanField
  | EnumField
  | LiteralField
  | UnionField
  | JsonField
  | UnsupportedField;
```

Example:

```ts
interface BaseField {
  kind: string;
  path: string;
  key?: string;
  label: string;
  description?: string;
  required?: boolean;
  readonly?: boolean;
  hidden?: boolean;
  ui?: FieldUiSchema;
}
```

Object:

```ts
interface ObjectField extends BaseField {
  kind: "object";
  fields: FormField[];
}
```

Primitive:

```ts
interface StringField extends BaseField {
  kind: "string";
  defaultValue?: string;
  placeholder?: string;
  multiline?: boolean;
  secret?: boolean;
}
```

Enum:

```ts
interface EnumField extends BaseField {
  kind: "enum";
  options: Array<{
    label: string;
    value: unknown;
    description?: string;
  }>;
}
```

Unsupported fallback:

```ts
interface JsonField extends BaseField {
  kind: "json";
  reason: string;
  schema?: unknown;
}
```

### Zod introspection scope

Start with common Zod shapes:

- `z.object`
- `z.string`
- `z.number`
- `z.boolean`
- `z.enum`
- `z.literal`
- `z.array`
- optional/default/nullable wrappers
- simple unions as JSON fallback initially
- refinements/transforms as canonical-validation-only constraints

Zod constructs that are hard to render should compile to `JsonField` or `UnsupportedField` while still using Zod for submit validation.

---

## 8. `uiSchema` design

Use a small project-specific, terminal-oriented `uiSchema`. Do not adopt a full web `react-jsonschema-form` style convention.

Suggested shape:

```ts
interface FormUiSchema {
  help?: string;
  order?: string[];
  submitLabel?: string;

  layout?: "single-column" | "sections";

  fields?: Record<string, FieldUiSchema>;
}

interface FieldUiSchema {
  label?: string;
  description?: string;
  placeholder?: string;

  widget?:
    | "text"
    | "textarea"
    | "password"
    | "number"
    | "checkbox"
    | "select"
    | "radio"
    | "json"
    | "hidden";

  readonly?: boolean;
  hidden?: boolean;

  section?: string;
  priority?: number;

  enumLabels?: Record<string, string>;
  enumDescriptions?: Record<string, string>;
}
```

Example:

```ts
uiSchema: {
  help: "Configure the PAM agent run.",
  order: ["agent", "input", "policy", "timeoutMs"],
  fields: {
    agent: {
      label: "Agent",
      widget: "select",
      description: "Typed PAM agent to run"
    },
    input: {
      label: "Structured input",
      widget: "json"
    },
    timeoutMs: {
      label: "Timeout",
      placeholder: "blank = default"
    }
  }
}
```

Rule: `uiSchema` must not change validation semantics. It may affect label, description, placeholder, widget preference, ordering, hidden/read-only presentation, and sectioning. It should not affect requiredness, allowed values, type, or constraints.

---

## 9. Renderer architecture

Renderer interface:

```ts
interface FormRenderer {
  kind: "json-editor" | "tui-generated" | "rpc" | "headless";

  supports(
    form: CompiledForm,
    ctx: unknown,
    options: SchemaFormOptions
  ): FormSupportResult;

  collect<T>(
    ctx: unknown,
    form: CompiledForm,
    options: SchemaFormOptions
  ): Promise<FormResult<T>>;
}

interface FormSupportResult {
  supported: boolean;
  score?: number;
  reason?: string;
  unsupportedPaths?: string[];
}
```

Renderer selection:

```txt
auto:
  1. generated TUI renderer if interactive/capable and field model is simple enough
  2. RPC renderer if available
  3. JSON editor renderer if ctx.ui.editor exists
  4. headless renderer
```

Respect explicit options:

```txt
mode: "json"  -> JSON renderer
mode: "form"  -> generated renderer if possible, otherwise JSON if fallbackJson !== false
mode: "auto"  -> best available
```

---

## 10. JSON editor renderer

This is the current behavior, promoted into a formal renderer.

Responsibilities:

- format initial value
- open `ctx.ui.editor`
- parse JSON
- canonical Zod validate for Zod schemas
- retry on invalid when enabled
- return `submitted/cancelled/invalid`

### Invalid retry UX

Since invalid inputs should re-open automatically:

```ts
retryOnInvalid: true
```

Behavior:

1. Open editor with initial JSON.
2. User submits invalid JSON or invalid schema value.
3. Notify with issues.
4. Re-open editor with the user's last submitted text.
5. Repeat until valid, cancelled, or `maxAttempts`.

Important: preserve invalid text exactly. Do not regenerate from skeleton after invalid input.

---

## 11. TUI generated renderer

### First version scope

Support only:

- object fields
- string
- number/integer
- boolean
- enum
- literal display
- nested object maybe as sections
- unsupported subtrees as JSON field

Defer:

- complex arrays
- arbitrary unions
- recursive schemas
- Zod effects/transforms as rendered controls
- deeply dynamic conditional forms

### Pi TUI constraints to follow

From Pi docs:

- Use `ctx.ui.custom()`.
- Component must implement `render(width): string[]`, `handleInput(data)`, and `invalidate()`.
- Every rendered line must be <= width.
- Use `truncateToWidth`, `visibleWidth`, and `wrapTextWithAnsi`.
- Use injected `theme` and `keybindings`.
- Call `tui.requestRender()` after state changes.
- Use `matchesKey()` and `Key`.
- For inputs, respect `Focusable` and `CURSOR_MARKER` for IME.
- If a container embeds `Input`/`Editor`, propagate focus.

### Suggested TUI interaction

```txt
Run PAM typed agent

> Agent              oracle
  Timeout (ms)       120000
  Mode               normal
  Input              { ... JSON ... }

Issues:
  $.timeoutMs: Expected positive integer

↑↓ move • enter edit/select • tab next • ctrl+s submit • esc cancel
```

Field editing model:

- Arrow up/down moves active field.
- Enter edits active field.
- Boolean toggles.
- Enum opens/selects with `SelectList`.
- String/number uses `Input`.
- Multiline/JSON uses `Editor`.
- Submit validates whole form with Zod.
- Invalid submit focuses first issue path if possible.

Use existing TUI components where possible: `Container`, `Text`, `Box`, `SelectList`, `Input`, `Editor`, and possibly `SettingsList` for settings-like booleans.

---

## 12. RPC/headless behavior

Short-term recommendation:

- Interactive TUI: generated renderer allowed.
- RPC: JSON editor fallback.
- Print/json/no UI: use explicit `noUiBehavior`.

Long-term RPC option: define a serializable form protocol:

```ts
interface SerializedForm {
  title: string;
  fields: SerializedField[];
  value: unknown;
  issues?: FormIssue[];
}
```

This would allow a GUI/RPC client to render native forms. Do not block TUI work on this.

---

## 13. No-UI behavior

Current behavior returns skeleton as submitted unless disabled. This is risky.

Recommendation:

```ts
noUiBehavior?: "cancel" | "submit-initial" | "submit-skeleton" | "error";
```

Recommended semantics:

- If `initial` exists and no UI: submit initial.
- If no initial:
  - compatibility default currently remains skeleton
  - future default should become cancel or error

Migration:

```ts
returnSkeletonWithoutUi: false => noUiBehavior: "cancel"
returnSkeletonWithoutUi: true/undefined => noUiBehavior: "submit-skeleton"
```

Mark `returnSkeletonWithoutUi` as deprecated later.

---

## 14. Wizard design

Current wizard is sequential only:

```ts
for step:
  collectSchemaInput()
  abort if not submitted
```

Recommended wizard model:

```ts
interface WizardOptions<TId extends string = string> {
  steps: WizardStep<TId>[];

  title?: string;
  initialValues?: Partial<Record<TId, unknown>>;
  review?: boolean;
  allowBack?: boolean;

  onStepSubmitted?: (
    stepId: TId,
    value: unknown,
    allValues: Partial<Record<TId, unknown>>
  ) => void | Promise<void>;

  onCancel?: (
    allValues: Partial<Record<TId, unknown>>
  ) => void | Promise<void>;
}
```

Generated wizard should support:

- Back
- Next
- Cancel
- progress indicator
- final review
- dirty cancel confirmation

Persistence recommendation: ephemeral by default. Expose hooks for persistence, but do not persist automatically because forms may contain sensitive data.

---

## 15. Migration plan

### Phase 1: clarify and stabilize current behavior

- Add documentation/comments for current `mode=form` fallback.
- Add tests for `submitLabel`, no-UI behavior, invalid retry disabled/default behavior, and PAM wrapper initial bypass behavior.
- Add `noUiBehavior` while preserving `returnSkeletonWithoutUi`.

### Phase 2: Zod canonical validation

- Add `schemaKind: "zod" | "json-schema-compat" | "auto"`.
- Add Zod validator adapter.
- Keep JSON Schema subset as compatibility only.
- Normalize issues with `source: "zod" | "json-schema-compat" | "form"`.

### Phase 3: field IR

- Add Zod-to-field compiler for object, string, number/integer, boolean, enum, literal, array, and unsupported-as-JSON.
- Apply `uiSchema`.
- Add tests for field model generation.

### Phase 4: renderer abstraction

- Move current JSON editor flow into `JsonEditorRenderer`.
- Add `HeadlessRenderer`.
- Add renderer selection.
- Preserve `collectSchemaInput()` behavior.

### Phase 5: invalid retry

- Add retry loop for JSON editor.
- Preserve invalid text between retries.
- Add max attempts.
- Add issue notification.

### Phase 6: generated TUI prototype

- Implement simple object form renderer.
- Use Pi TUI components and documented rules.
- Support string/number/boolean/enum/literal.
- Fall back to JSON for unsupported fields.
- Add state-machine tests and manual/integration TUI QA.

### Phase 7: wizard upgrade

- Add back/review options.
- Add step state.
- Add persistence hooks.
- Keep old sequential behavior as default.

---

## 16. Testing strategy

Unit tests:

- Zod schema detection
- Zod validation issue normalization
- legacy JSON compatibility validation issue normalization
- field IR compilation from Zod
- `uiSchema` ordering/labels/widgets
- no-UI policy
- JSON retry behavior
- wizard back/review state machine

Compatibility tests should continue to pass initially:

- skeleton generation
- JSON fallback
- no-UI skeleton compatibility
- wizard sequential collection
- PAM wrapper behavior

TUI tests:

- active field movement
- edit commit/cancel
- issue-to-field focus
- submit validation
- fallback JSON field behavior

Manual Pi TUI QA:

- width truncation
- theme changes/invalidation
- keybindings
- IME focus behavior
- escape/cancel
- terminal resizing

---

## 17. Main risks and tradeoffs

### Risk: Zod introspection is less schema-data-native than JSON Schema

Mitigation: start with common Zod constructs and use JSON field fallback for effects, transforms, complex unions, and unsupported shapes. Always rely on Zod for final submit validation.

### Risk: too much abstraction too early

Mitigation: keep JSON editor as first formal renderer; add field IR only for simple forms.

### Risk: Zod features that cannot be rendered

Mitigation: refinements/transforms validate canonically but may not render as controls. Display them as help/constraints only where feasible.

### Risk: direct TUI dependency in shared

Mitigation: keep generated TUI renderer in an adapter layer.

### Risk: hidden behavior changes in no-UI mode

Mitigation: use compatibility defaults first; deprecate gradually.

### Risk: RPC divergence

Mitigation: use JSON fallback short-term; add serialized form protocol later if needed.

---

## 18. Open questions

- Where exactly should the generated TUI renderer live: `packages/shared/src/pi/forms` or `packages/pam/src/ui/forms`?
- Should Zod be a runtime dependency of `packages/shared`, a peer dependency, or an optional adapter dependency?
- Which Zod versions/features should the field compiler explicitly support?
- Should `mode: "form"` fail when generated rendering is unsupported and `fallbackJson === false`?
- Should retry-on-invalid become default for interactive UI?
- Should `submitLabel` be used in JSON editor titles immediately?
- Should PAM wrapper continue returning `options.initial` without validation, or should it route through shared Zod validation?

## Bottom-line recommendation

Adopt this Zod-only design:

```txt
Zod schema
  ↓
canonical Zod validator
  ↓
Zod-to-field IR compiler
  ↓
renderer selection
  ↓
JSON editor / generated Pi TUI / RPC fallback / headless
  ↓
FormResult
```

Implement incrementally, with current JSON editor behavior preserved as the stable compatibility baseline.
