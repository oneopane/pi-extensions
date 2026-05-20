import { resolve } from "node:path";
import { createIsolatedPiEnvironment, type PiTestEnvironment } from "./pi-isolation";

export type DummySdkSessionOptions = {
  cwd: string;
  rulesPath: string;
  extensionPaths?: string[];
  tools?: string[];
  prefix?: string;
};

export type DummySdkSession = any;

async function loadPiSdk(cwd: string): Promise<any> {
  const dynamicImport = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<any>;
  try {
    return await dynamicImport("@earendil-works/pi-coding-agent");
  } catch {
    return await dynamicImport(resolve(cwd, "node_modules/@earendil-works/pi-coding-agent/dist/index.js"));
  }
}

export async function createDummySdkSession(options: DummySdkSessionOptions): Promise<{ session: DummySdkSession; environment: PiTestEnvironment; cleanup(): Promise<void> }> {
  const { AuthStorage, createAgentSession, DefaultResourceLoader, ModelRegistry, SessionManager, SettingsManager } = await loadPiSdk(options.cwd);
  const environment = await createIsolatedPiEnvironment(options.prefix ?? "pi-sdk-session-");
  const previousRules = process.env.PI_DUMMY_RULES;
  process.env.PI_DUMMY_RULES = resolve(options.cwd, options.rulesPath);

  const authStorage = AuthStorage.create(resolve(environment.root, "auth.json"));
  const modelRegistry = ModelRegistry.create(authStorage, resolve(environment.root, "models.json"));
  const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false } });
  const resourceLoader = new DefaultResourceLoader({
    cwd: options.cwd,
    agentDir: environment.root,
    additionalExtensionPaths: [resolve(options.cwd, "../../packages/dummy-model/index.ts"), ...(options.extensionPaths ?? []).map(path => resolve(options.cwd, path))],
  });
  await resourceLoader.reload();

  const { session } = await createAgentSession({
    cwd: options.cwd,
    agentDir: environment.root,
    resourceLoader,
    sessionManager: SessionManager.inMemory(options.cwd),
    settingsManager,
    authStorage,
    modelRegistry,
    tools: options.tools,
  });
  const model = modelRegistry.find("dummy", "rulebot");
  if (!model) throw new Error("dummy/rulebot was not registered");
  await session.setModel(model);

  return {
    session,
    environment,
    cleanup: async () => {
      session.dispose();
      if (previousRules === undefined) delete process.env.PI_DUMMY_RULES;
      else process.env.PI_DUMMY_RULES = previousRules;
      await environment.cleanup();
    },
  };
}
