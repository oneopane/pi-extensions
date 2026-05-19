import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface HunkInvocation {
  command: string;
  argsPrefix: string[];
  displayCommand: string;
}

export interface HunkJsonRunOptions {
  stdin?: string;
  cwd?: string;
}

const MAX_ERROR_PREVIEW_BYTES = 4_000;

function previewOutput(value: string) {
  if (value.length <= MAX_ERROR_PREVIEW_BYTES) {
    return value;
  }

  return `${value.slice(0, MAX_ERROR_PREVIEW_BYTES)}\n… [truncated ${
    value.length - MAX_ERROR_PREVIEW_BYTES
  } chars]`;
}

function packageRoot() {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..");
}

function shouldRunWithNode(command: string) {
  return command.endsWith("/bin/hunk.cjs") || command.endsWith("\\bin\\hunk.cjs");
}

/** Resolve the Hunk launcher used by Pi extension tools without invoking a shell. */
export function resolveHunkInvocation(): HunkInvocation {
  const envCommand = process.env.HUNK_PI_COMMAND?.trim();
  if (envCommand) {
    if (shouldRunWithNode(envCommand)) {
      return {
        command: process.execPath,
        argsPrefix: [envCommand],
        displayCommand: envCommand,
      };
    }

    return {
      command: envCommand,
      argsPrefix: [],
      displayCommand: envCommand,
    };
  }

  const candidateLaunchers = [
    resolve(packageRoot(), "bin", "hunk.cjs"),
    resolve(packageRoot(), "node_modules", "hunkdiff", "bin", "hunk.cjs"),
  ];
  const packagedLauncher = candidateLaunchers.find((candidate) => existsSync(candidate));
  if (packagedLauncher) {
    return {
      command: process.execPath,
      argsPrefix: [packagedLauncher],
      displayCommand: "hunk",
    };
  }

  return {
    command: "hunk",
    argsPrefix: [],
    displayCommand: "hunk",
  };
}

/** Return the human-facing command vector stored in tool result details. */
export function displayHunkCommand(args: string[], invocation = resolveHunkInvocation()) {
  return [invocation.displayCommand, ...args];
}

/** Invoke Hunk with argv-array arguments, parse stdout as JSON, and honor abort signals. */
export function runHunkJson<T = unknown>(
  args: string[],
  signal?: AbortSignal,
  options: HunkJsonRunOptions = {},
): Promise<T> {
  const invocation = resolveHunkInvocation();
  const childArgs = [...invocation.argsPrefix, ...args];

  return new Promise<T>((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      rejectPromise(new Error("Hunk command aborted before it started."));
      return;
    }

    const child = spawn(invocation.command, childArgs, {
      cwd: options.cwd,
      env: process.env,
      shell: false,
      stdio: [options.stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const rejectOnce = (error: Error) => {
      if (settled) return;
      settled = true;
      rejectPromise(error);
    };

    const abort = () => {
      child.kill("SIGTERM");
    };

    signal?.addEventListener("abort", abort, { once: true });

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.on("error", (error) => {
      signal?.removeEventListener("abort", abort);
      rejectOnce(new Error(`Failed to start Hunk command: ${error.message}`));
    });

    child.on("close", (code, processSignal) => {
      signal?.removeEventListener("abort", abort);
      if (settled) return;
      settled = true;

      if (signal?.aborted || processSignal) {
        rejectPromise(new Error(`Hunk command aborted${processSignal ? ` (${processSignal})` : ""}.`));
        return;
      }

      if (code !== 0) {
        rejectPromise(
          new Error(
            [
              `Hunk command failed with exit code ${code ?? "unknown"}.`,
              stderr.trim() ? `stderr:\n${previewOutput(stderr.trim())}` : undefined,
              stdout.trim() ? `stdout:\n${previewOutput(stdout.trim())}` : undefined,
            ]
              .filter(Boolean)
              .join("\n"),
          ),
        );
        return;
      }

      try {
        resolvePromise(JSON.parse(stdout) as T);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        rejectPromise(
          new Error(
            [
              `Hunk command did not emit valid JSON: ${message}`,
              stdout.trim() ? `stdout:\n${previewOutput(stdout.trim())}` : "stdout was empty.",
              stderr.trim() ? `stderr:\n${previewOutput(stderr.trim())}` : undefined,
            ]
              .filter(Boolean)
              .join("\n"),
          ),
        );
      }
    });

    if (options.stdin !== undefined) {
      child.stdin?.end(options.stdin);
    }
  });
}
