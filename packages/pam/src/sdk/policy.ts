import { definePolicy } from "./define";
import type { PolicyDefinition } from "./types";

export const BUILTIN_POLICY_IDS = ["no-tools", "read-only", "verify", "repo-edit", "shell-limited", "full-local"] as const;
export type BuiltinPolicyId = typeof BUILTIN_POLICY_IDS[number];

export const builtinPolicies: Record<BuiltinPolicyId, PolicyDefinition> = {
  "no-tools": definePolicy({ id: "no-tools", description: "Disable all tools for model-backed execution.", tools: { allow: [] }, limits: { timeoutMs: 600_000, maxPromptBytes: 128_000, maxToolCalls: 0 } }),
  "read-only": definePolicy({ id: "read-only", description: "Allow read-only repository inspection tools.", tools: { allow: ["read", "grep", "find", "ls"], deny: ["write", "edit", "bash"] }, filesystem: { readRoots: ["<cwd>"], writeRoots: [], denyGlobs: [".env", "**/.env", "**/secrets/**"] }, limits: { timeoutMs: 600_000, maxPromptBytes: 128_000, maxToolCalls: 100 } }),
  verify: definePolicy({ id: "verify", description: "Allow validation/check commands with shell plus read-only repository tools.", tools: { allow: ["read", "grep", "find", "ls", "bash"], deny: ["edit", "write"] }, filesystem: { readRoots: ["<cwd>"], writeRoots: [], denyGlobs: [".env", "**/.env", "**/secrets/**"] }, limits: { timeoutMs: 600_000, maxPromptBytes: 128_000, maxToolCalls: 100 } }),
  "repo-edit": definePolicy({ id: "repo-edit", description: "Allow repository reads and file edits, but no shell.", tools: { allow: ["read", "grep", "find", "ls", "edit", "write"], deny: ["bash"] }, filesystem: { readRoots: ["<cwd>"], writeRoots: ["<cwd>"], denyGlobs: [".env", "**/.env", "**/secrets/**"] }, limits: { timeoutMs: 600_000, maxPromptBytes: 128_000, maxToolCalls: 100 } }),
  "shell-limited": definePolicy({ id: "shell-limited", description: "Allow repository tools including shell with catastrophic safety gates.", tools: { allow: ["read", "grep", "find", "ls", "edit", "write", "bash"] }, filesystem: { readRoots: ["<cwd>"], writeRoots: ["<cwd>"], denyGlobs: [".env", "**/.env", "**/secrets/**"] }, limits: { timeoutMs: 600_000, maxPromptBytes: 128_000, maxToolCalls: 100 } }),
  "full-local": definePolicy({ id: "full-local", description: "Allow the normal local Pi tool posture with catastrophic safety gates.", tools: { deny: [] }, filesystem: { readRoots: ["<cwd>"], writeRoots: ["<cwd>"], denyGlobs: [".env", "**/.env", "**/secrets/**"] }, limits: { timeoutMs: 900_000, maxPromptBytes: 192_000, maxToolCalls: 200 } })
};

export function getBuiltinPolicy(id: string): PolicyDefinition | undefined { return builtinPolicies[id as BuiltinPolicyId]; }
