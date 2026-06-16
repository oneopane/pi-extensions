import { Ajv, type ErrorObject, type ValidateFunction } from "ajv";
import { stableStringify } from "./stable-json.js";

export function validateLoopStateSchema(schema: unknown): void {
  compileLoopStateSchema(schema);
}

export function validateLoopState(schema: unknown, value: unknown, label: string): void {
  stableStringify(value);
  const validate = compileLoopStateSchema(schema);
  if (validate(value)) return;
  throw new Error(`${label} does not match loop state schema: ${formatAjvErrors(validate.errors)}`);
}

function compileLoopStateSchema(schema: unknown): ValidateFunction {
  if (!isSchemaObject(schema)) throw new Error("loop state schema must be an object");

  const ajv = new Ajv({ allErrors: true, strictSchema: true, strictTypes: false });
  try {
    if (!ajv.validateSchema(schema)) {
      throw new Error(formatAjvErrors(ajv.errors));
    }
    return ajv.compile(schema);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`invalid loop state schema: ${message}`);
  }
}

function isSchemaObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function formatAjvErrors(errors: ErrorObject[] | null | undefined): string {
  if (!errors?.length) return "unknown validation error";
  return errors
    .map((error) => {
      const location = error.instancePath || "/";
      const message = error.message ?? "is invalid";
      return `${location} ${message}`;
    })
    .join("; ");
}
