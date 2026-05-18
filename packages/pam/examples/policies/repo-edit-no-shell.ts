import { definePolicy } from "../../src/sdk";

export default definePolicy({
  id: "repo-edit-no-shell",
  description: "Allow repository reads and edits, but no shell.",
  tools: { allow: ["read", "grep", "find", "ls", "edit", "write"], deny: ["bash"] },
  filesystem: {
    readRoots: ["<cwd>"],
    writeRoots: ["<cwd>"],
    denyGlobs: [".env", "**/.env", "**/secrets/**"],
  },
  limits: { timeoutMs: 600_000, maxPromptBytes: 128_000, maxToolCalls: 100 },
});
