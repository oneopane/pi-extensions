export type DummyPiOptions = {
  rulesPath?: string;
  extension?: string;
  extraExtensions?: string[];
  noSession?: boolean;
};

export function dummyModelArgs(options: DummyPiOptions = {}): string[] {
  const args = ["--no-extensions", "-e", "./packages/dummy-model/index.ts"];
  for (const extension of [options.extension, ...(options.extraExtensions ?? [])].filter(Boolean) as string[]) {
    args.push("--extension", extension);
  }
  args.push("--provider", "dummy", "--model", "rulebot");
  if (options.noSession ?? true) args.splice(0, 0, "--no-session");
  return args;
}

export function dummyModelEnv(options: DummyPiOptions = {}): NodeJS.ProcessEnv {
  return { ...process.env, ...(options.rulesPath ? { PI_DUMMY_RULES: options.rulesPath } : {}), NO_COLOR: "1" };
}
