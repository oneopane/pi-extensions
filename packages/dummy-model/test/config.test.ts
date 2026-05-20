import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDummyModelConfig, resolveRuleFilePath } from "../src/config";

describe("dummy model config discovery", () => {
  test("discovers .pi/dummy-model/rules.json when PI_DUMMY_RULES is unset", async () => {
    const root = await mkdtemp(join(tmpdir(), "dummy-rules-discovery-"));
    const rulesPath = join(root, ".pi", "dummy-model", "rules.json");
    await mkdir(join(root, ".pi", "dummy-model"), { recursive: true });
    await writeFile(rulesPath, JSON.stringify({ version: 1, rules: [{ id: "default", when: { lastUserIncludes: "hello" }, respond: [{ text: "from default rules" }] }] }));

    const env = { ...process.env, PI_DUMMY_RULES: undefined };
    expect(resolveRuleFilePath(root, env)).toBe(rulesPath);
    const config = loadDummyModelConfig(root, env);
    expect(config.ruleFilePath).toBe(rulesPath);
    expect(config.ruleFile?.rules[0]?.id).toBe("default");
    expect(config.loadError).toBeUndefined();
  });

  test("PI_DUMMY_RULES overrides conventional discovery", async () => {
    const root = await mkdtemp(join(tmpdir(), "dummy-rules-explicit-"));
    const explicitPath = join(root, "explicit.rules.json");
    await mkdir(join(root, ".pi", "dummy-model"), { recursive: true });
    await writeFile(join(root, ".pi", "dummy-model", "rules.json"), JSON.stringify({ version: 1, rules: [{ id: "default", when: {}, respond: [{ text: "default" }] }] }));
    await writeFile(explicitPath, JSON.stringify({ version: 1, rules: [{ id: "explicit", when: {}, respond: [{ text: "explicit" }] }] }));

    const config = loadDummyModelConfig(root, { ...process.env, PI_DUMMY_RULES: "explicit.rules.json" });
    expect(config.ruleFilePath).toBe(explicitPath);
    expect(config.ruleFile?.rules[0]?.id).toBe("explicit");
  });
});
