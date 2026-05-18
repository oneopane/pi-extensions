import { definePolicy } from "../../extensions/pam/src/sdk";

export default definePolicy({
  id: "repo-test",
  description: "Allow read-only repository inspection plus shell commands for tests; disallow direct file edits.",
  tools: { allow: ["read", "grep", "find", "ls", "bash"], deny: ["edit", "write"] },
  filesystem: {
    readRoots: ["<cwd>"],
    writeRoots: [],
    denyGlobs: [".env", "**/.env", "**/secrets/**"],
  },
  limits: { timeoutMs: 900_000, maxPromptBytes: 128_000, maxToolCalls: 120 },
});
