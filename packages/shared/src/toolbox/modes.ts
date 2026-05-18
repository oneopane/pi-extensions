import type { ToolBoxModeStore } from "./types";

export const standardModes = [
  "normal",
  "compact",
  "expanded",
  "debug",
  "audit",
  "copy-friendly",
  "answer-only"
] as const;

export function createModeStore<TMode extends string = string>(options: {
  modes: readonly TMode[];
  defaultMode: TMode;
}): ToolBoxModeStore<TMode> {
  const modes = [...options.modes];
  if (!modes.length) throw new Error("Tool-box mode store requires at least one mode");
  if (!modes.includes(options.defaultMode)) throw new Error(`Default tool-box mode is not declared: ${options.defaultMode}`);
  let current = options.defaultMode;

  return {
    get(): TMode {
      return current;
    },
    set(mode: TMode): TMode {
      if (!modes.includes(mode)) throw new Error(`Unknown tool-box mode: ${mode}`);
      current = mode;
      return current;
    },
    cycle(): TMode {
      const index = modes.indexOf(current);
      current = modes[(index + 1) % modes.length] ?? options.defaultMode;
      return current;
    },
    list(): TMode[] {
      return [...modes];
    }
  };
}
