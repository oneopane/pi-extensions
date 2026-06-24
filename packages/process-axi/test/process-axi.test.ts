import { describe, expect, test } from "bun:test";

import { __testing } from "../index.js";

describe("process-axi bash filter", () => {
  test("blocks direct process mutations and suggests managed jobs", () => {
    expect(__testing.processShellBlockReason("kill 123")).toContain("blocked");
    expect(__testing.processShellBlockReason("bun run dev")).toContain("managed jobs");
    expect(__testing.processShellBlockReason("curl http://localhost:3000/health")).toContain("process_check");
  });

  test("does not block unrelated bounded commands", () => {
    expect(__testing.processShellBlockReason("bun run typecheck:process-axi")).toBeUndefined();
    expect(__testing.processShellBlockReason("echo hello")).toBeUndefined();
  });
});
