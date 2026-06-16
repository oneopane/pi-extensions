import assert from "node:assert/strict";
import test from "node:test";
import { validateLoopState, validateLoopStateSchema } from "../src/schema.js";
import { safeKey, sha256Json, stableStringify } from "../src/stable-json.js";

test("stableStringify sorts object keys recursively", () => {
  const left = { b: 1, a: { z: true, y: [3, { b: "two", a: "one" }] } };
  const right = { a: { y: [3, { a: "one", b: "two" }], z: true }, b: 1 };

  assert.equal(stableStringify(left), '{"a":{"y":[3,{"a":"one","b":"two"}],"z":true},"b":1}');
  assert.equal(stableStringify(left), stableStringify(right));
  assert.equal(sha256Json(left), sha256Json(right));
  assert.match(sha256Json(left), /^[a-f0-9]{64}$/);
});

test("stableStringify handles primitives and arrays", () => {
  assert.equal(stableStringify(null), "null");
  assert.equal(stableStringify("text"), '"text"');
  assert.equal(stableStringify(42), "42");
  assert.equal(stableStringify(false), "false");
  assert.equal(stableStringify(["a", 1, true, null]), '["a",1,true,null]');
});

test("stableStringify rejects non-JSON-compatible values", () => {
  assert.throws(() => stableStringify({ value: undefined }), /not JSON-compatible/);
  assert.throws(() => stableStringify({ value: Number.NaN }), /finite number/);
  assert.throws(() => stableStringify({ value: Infinity }), /finite number/);
  assert.throws(() => stableStringify({ value: () => undefined }), /not JSON-compatible/);
  assert.throws(() => stableStringify(new Date("2020-01-01T00:00:00Z")), /plain JSON object/);

  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.throws(() => stableStringify(circular), /circular reference/);
});

test("stableStringify rejects sparse arrays", () => {
  const sparse = ["first", "second"];
  delete sparse[1];

  assert.throws(() => stableStringify(sparse), /sparse array slot/);
});

test("safeKey removes filesystem hazards and keeps keys distinct", () => {
  const traversal = safeKey("../plans/loop");
  const windowsTraversal = safeKey("..\\plans\\loop");
  const reserved = safeKey("CON");
  const empty = safeKey("   ");

  for (const key of [traversal, windowsTraversal, reserved, empty]) {
    assert.doesNotMatch(key, /[\\/]/);
    assert.doesNotMatch(key, /^\.\.?$/);
    assert.match(key, /^[A-Za-z0-9._-]+-[a-f0-9]{12}$/);
  }

  assert.notEqual(traversal, windowsTraversal);
  assert.match(reserved, /^key-[a-f0-9]{12}$/);
  assert.match(empty, /^key-[a-f0-9]{12}$/);
});

test("validateLoopState accepts values matching the declared schema", () => {
  const schema = {
    type: "object",
    properties: {
      status: { type: "string", enum: ["pending", "done"] },
      count: { type: "integer", minimum: 0 },
    },
    required: ["status", "count"],
    additionalProperties: false,
  };

  assert.doesNotThrow(() => validateLoopStateSchema(schema));
  assert.doesNotThrow(() => validateLoopState(schema, { status: "pending", count: 0 }, "initial state"));
});

test("validateLoopState reports missing and extra properties", () => {
  const schema = {
    type: "object",
    properties: {
      status: { type: "string" },
      count: { type: "integer" },
    },
    required: ["status", "count"],
    additionalProperties: false,
  };

  assert.throws(
    () => validateLoopState(schema, { status: "pending" }, "loaded state"),
    /loaded state does not match loop state schema: .*required property 'count'/,
  );
  assert.throws(
    () => validateLoopState(schema, { status: "pending", count: 1, extra: true }, "reducer output"),
    /reducer output does not match loop state schema: .*additional properties/,
  );
});

test("validateLoopStateSchema catches invalid schemas and keyword typos", () => {
  assert.throws(() => validateLoopStateSchema("object"), /loop state schema must be an object/);
  assert.throws(() => validateLoopStateSchema([]), /loop state schema must be an object/);
  assert.throws(
    () => validateLoopStateSchema({ type: "object", additionalProperies: false }),
    /invalid loop state schema: .*additionalProperies/,
  );
});
