import { definePolicy } from "../../extensions/pam/src/sdk";

export default definePolicy({
  id: "session-librarian-tools",
  description: "Allow bounded Pi session search/excerpt tools plus read-only filesystem inspection.",
  tools: { allow: ["read", "grep", "find", "ls", "pam_session_search", "pam_session_excerpt", "pam_ref_read", "pam_ref_validate", "pam_artifact_query"], deny: ["bash", "edit", "write"] },
  filesystem: {
    readRoots: ["<cwd>", "<home>/.pi"],
    writeRoots: [],
    denyGlobs: [".env", "**/.env", "**/secrets/**"],
  },
  limits: { timeoutMs: 600_000, maxPromptBytes: 128_000, maxToolCalls: 80 },
});
