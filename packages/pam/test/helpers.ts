import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePi, withEnv } from "../../../test/helpers";
import { MeshStore } from "../src/store";

export { fakePi, withEnv };

export async function tempStore(prefix = "pam-test-") {
  const root = await mkdtemp(join(tmpdir(), prefix));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return { root, store };
}
