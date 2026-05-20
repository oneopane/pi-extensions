import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type PiTestEnvironment = {
  root: string;
  env: NodeJS.ProcessEnv;
  cleanup(): Promise<void>;
};

export async function createIsolatedPiEnvironment(prefix = "pi-test-"): Promise<PiTestEnvironment> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  const piHome = join(root, "pi-home");
  const sessionDir = join(root, "sessions");
  const logDir = join(root, "logs");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PI_CODING_AGENT_DIR: piHome,
    PI_CODING_AGENT_SESSION_DIR: sessionDir,
    PI_LOG_DIR: logDir,
    NO_COLOR: "1"
  };
  return {
    root,
    env,
    cleanup: async () => { await rm(root, { recursive: true, force: true }); }
  };
}
