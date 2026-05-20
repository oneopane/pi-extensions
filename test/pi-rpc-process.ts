import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

export type PiRpcProcess = {
  child: ChildProcessWithoutNullStreams;
  stderr(): string;
  send(message: unknown): void;
  waitForResponse(id: string, timeoutMs?: number): Promise<any>;
  waitForEvent(predicate: (event: any) => boolean, label?: string, timeoutMs?: number): Promise<any[]>;
  close(): void;
};

export function startPiRpc(args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv }): PiRpcProcess {
  const stderrChunks: string[] = [];
  const child = spawn("pi", ["--mode", "rpc", ...args], { cwd: options.cwd, env: { ...process.env, NO_COLOR: "1", ...options.env }, stdio: "pipe" });
  child.stderr.on("data", chunk => stderrChunks.push(chunk.toString("utf8")));
  const stderr = () => stderrChunks.join("");
  let buffer = "";
  const waiters = new Set<(event: any) => void>();
  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    for (;;) {
      const newline = buffer.indexOf("\n");
      if (newline < 0) break;
      const rawLine = buffer.slice(0, newline).replace(/\r$/, "");
      buffer = buffer.slice(newline + 1);
      if (!rawLine.trim()) continue;
      try {
        const event = JSON.parse(rawLine);
        for (const waiter of [...waiters]) waiter(event);
      } catch {
        // Ignore non-JSON diagnostics on stdout.
      }
    }
  });

  const waitForEvent = (predicate: (event: any) => boolean, label = "event", timeoutMs = 10_000): Promise<any[]> => {
    const events: any[] = [];
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => cleanup(new Error(`Timed out waiting for RPC ${label}. stderr:\n${stderr()}`)), timeoutMs);
      const onExit = (code: number | null, signal: NodeJS.Signals | null) => cleanup(new Error(`pi RPC exited before ${label}: code=${code} signal=${signal} stderr:\n${stderr()}`));
      const onError = (error: Error) => cleanup(error);
      const onEvent = (event: any) => {
        events.push(event);
        if (predicate(event)) cleanup(undefined, events);
      };
      const cleanup = (error?: Error, result?: any[]) => {
        clearTimeout(timeout);
        waiters.delete(onEvent);
        child.off("exit", onExit);
        child.off("error", onError);
        if (error) reject(error);
        else resolve(result ?? events);
      };
      waiters.add(onEvent);
      child.once("exit", onExit);
      child.once("error", onError);
    });
  };

  return {
    child,
    stderr,
    send(message: unknown) { child.stdin.write(`${JSON.stringify(message)}\n`); },
    waitForResponse(id: string, timeoutMs?: number) { return waitForEvent(event => event?.type === "response" && event.id === id, `response ${id}`, timeoutMs).then(events => events.at(-1)); },
    waitForEvent,
    close() { child.kill(); }
  };
}
