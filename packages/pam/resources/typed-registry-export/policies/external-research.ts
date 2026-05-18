import { definePolicy } from "../../extensions/pam/src/sdk";

export default definePolicy({
  id: "external-research",
  description: "Read-only external research policy for docs, GitHub, issue/PR/release lookup, and temp-dir source inspection; no project source edits.",
  tools: { allow: ["read", "grep", "find", "ls", "bash", "write", "pam_ref_read", "pam_artifact_query"], deny: ["edit"] },
  filesystem: {
    readRoots: ["<cwd>", "/tmp", "${TMPDIR}"],
    writeRoots: ["<cwd>", "/tmp", "${TMPDIR}"],
    denyGlobs: [".env", "**/.env", "**/secrets/**", "**/.ssh/**", "**/.aws/**"],
  },
  limits: { timeoutMs: 900_000, maxPromptBytes: 192_000, maxToolCalls: 180 },
});
