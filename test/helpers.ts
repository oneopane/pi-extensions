export type EnvPatch = Record<string, string | undefined>;

export async function withEnv<T>(patch: EnvPatch, fn: () => T | Promise<T>): Promise<T> {
  const previous: EnvPatch = {};
  for (const key of Object.keys(patch)) {
    previous[key] = process.env[key];
    const next = patch[key];
    if (next === undefined) delete process.env[key];
    else process.env[key] = next;
  }

  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

export function fakePi(overrides: Record<string, unknown> = {}) {
  const commands: Record<string, any> = {};
  const tools: Record<string, any> = {};
  const handlers: Record<string, any[]> = {};
  const messages: Array<{ message: any; options: any }> = [];

  const pi = {
    registerCommand(name: string, command: any) {
      commands[name] = command;
    },
    registerTool(tool: any) {
      tools[tool.name] = tool;
    },
    on(event: string, handler: any) {
      handlers[event] ??= [];
      handlers[event].push(handler);
    },
    sendMessage(message: any, options?: any) {
      messages.push({ message, options });
      return Promise.resolve();
    },
    ...overrides,
  };

  return { pi, commands, tools, handlers, messages };
}
