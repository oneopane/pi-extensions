import { definePolicy } from "../../extensions/pam/src/sdk";

export default definePolicy({
  id: "artifact-write",
  description: "Allow read-only inspection plus shell/listing and report artifact writes; no source edit tool.",
  tools: { allow: ["read", "grep", "find", "ls", "bash", "write", "pam_ref_read", "pam_ref_validate", "pam_artifact_query"], deny: ["edit"] },
  filesystem: {
    readRoots: ["<cwd>"],
    writeRoots: ["<cwd>"],
    denyGlobs: [".env", "**/.env", "**/secrets/**"],
  },
  limits: { timeoutMs: 900_000, maxPromptBytes: 192_000, maxToolCalls: 160 },
});
