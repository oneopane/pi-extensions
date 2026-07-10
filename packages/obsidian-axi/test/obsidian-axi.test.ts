import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { __testing } from "../index";

let root: string;
const vault = () => ({ id: "test", path: root });

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "obsidian-axi-"));
	mkdirSync(join(root, "Docs"), { recursive: true });
	writeFileSync(join(root, "Overview.md"), "# Overview\n\nSee [[Docs/Guide#Install]] and [[Docs/Guide#Missing]].\n", "utf-8");
	writeFileSync(join(root, "Docs", "Guide.md"), "# Guide\n\n## Install\nSteps.\n\n## Parent\n\n### Child\nDetails.\n", "utf-8");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("vault-relative and heading refs", () => {
	test("accepts safe path#Heading refs and rejects unsafe paths", () => {
		expect(__testing.parseNoteRef("Docs/Guide.md#Install")).toEqual({ path: "Docs/Guide.md", heading: "Install", headingPath: ["Install"], headingSearch: false });
		expect(__testing.parseNoteRef("Docs/Guide.md#Parent#Child")).toEqual({ path: "Docs/Guide.md", heading: "Child", headingPath: ["Parent", "Child"], headingSearch: false });
		expect(__testing.isVaultRelative("Docs/Guide.md#Install")).toBe(true);
		expect(__testing.isVaultRelative("../Guide.md#Install")).toBe(false);
		expect(__testing.isVaultRelative("/tmp/Guide.md#Install")).toBe(false);
	});

	test("validates wikilink heading targets", () => {
		const text = "[[Docs/Guide#Install]]\n[[Docs/Guide#Missing]]\n[[Missing#Nope]]\n[[#Overview]]\n[[Docs/Guide#Parent#Child]]\n[[## search]]";
		const issues = __testing.headingLinkIssuesFromPage(vault(), "Overview.md", text);
		expect(issues).toEqual([
			{ path: "Overview.md", line: 2, target: "Docs/Guide", heading: "Missing", headingPath: ["Missing"], issue: "missing_heading" },
			{ path: "Overview.md", line: 3, target: "Missing", heading: "Nope", headingPath: ["Nope"], issue: "missing_page" },
			{ path: "Overview.md", line: 6, target: "", heading: undefined, headingPath: [], issue: "heading_search" },
		]);
	});
});

describe("repo-local vault resolution", () => {
	test("does not infer a vault from a .obsidian marker or application config", () => {
		const project = mkdtempSync(join(tmpdir(), "obsidian-axi-unconfigured-"));
		try {
			mkdirSync(join(project, ".obsidian"));
			expect(__testing.findActiveVault(project, {})).toBeUndefined();
			expect(__testing.findActiveVault(project, { PI_OBSIDIAN_VAULT_ID: "configured", PI_OBSIDIAN_VAULT_PATH: root })).toEqual({ id: "configured", path: realpathSync(root) });
		} finally {
			rmSync(project, { recursive: true, force: true });
		}
	});

	test("resolves .agent/project.json docs symlink to canonical vault realpath", () => {
		const project = mkdtempSync(join(tmpdir(), "obsidian-axi-project-"));
		try {
			mkdirSync(join(project, ".agent"), { recursive: true });
			const link = join(project, "docs");
			symlinkSync(root, link);
			writeFileSync(join(project, ".agent", "project.json"), JSON.stringify({ project: "rmh", docs: { path: "docs", kind: "obsidian-vault", vaultId: "rmh-docs" } }), "utf-8");
			const found = __testing.findActiveVault(project);
			expect(found).toEqual({ id: "rmh-docs", path: realpathSync(root) });
			expect(__testing.isInsideVault(found!, "docs/Overview.md", project)).toBe(true);
		} finally {
			rmSync(project, { recursive: true, force: true });
		}
	});
});

describe("bash write protection", () => {
	test("detects echo/printf redirections into the vault", () => {
		expect(__testing.isMutatingBash(`echo hi > "${join(root, "Overview.md")}"`)).toBe(true);
		expect(__testing.commandTouchesVault(vault(), `echo hi > "${join(root, "Overview.md")}"`)).toBe(true);
		expect(__testing.isMutatingBash(`printf hi >> Docs/Guide.md`)).toBe(true);
		expect(__testing.commandTouchesVault(vault(), `cd "${root}" && printf hi >> Docs/Guide.md`)).toBe(true);
	});

	test("blocks interpreter scripts that reference vault paths", () => {
		const command = `python3 - <<'PY'\nfrom pathlib import Path\nPath('${join(root, "Overview.md")}').write_text('changed')\nPY`;
		expect(__testing.invokesScriptInterpreter(command)).toBe(true);
		expect(__testing.commandTouchesVault(vault(), command)).toBe(true);
		expect(__testing.isProtectedMutatingBash(vault(), command)).toBe(true);
		expect(__testing.pathTouchesForToolCall(vault(), "bash", { command }, root)).toMatchObject([
			{ operation: "shell_write", path: "Overview.md", role: "command_arg" },
		]);
	});

	test("detects read-only shell commands scoped to the vault for strict blocking", () => {
		expect(__testing.isMutatingBash("rg foo 2>/dev/null")).toBe(false);
		expect(__testing.isProtectedMutatingBash(vault(), "rg foo 2>/dev/null")).toBe(false);
		expect(__testing.commandTouchesVault(vault(), `cd "${root}" && rg foo`)).toBe(true);
	});
});

describe("heading link formatting", () => {
	test("resolves canonical nested heading links and expands placeholders", () => {
		expect(__testing.resolveHeadingLink(vault(), "Docs/Guide.md", "Parent#Child").link).toBe("[[Docs/Guide#Parent#Child]]");
		expect(__testing.expandHeadingLinkPlaceholders(vault(), "See {{heading-link: Docs/Guide.md | Parent#Child}}.").text).toBe("See [[Docs/Guide#Parent#Child]].");
	});
});

describe("docs vcs reports", () => {
	test("parses jj status rows and suggests docs messages", () => {
		expect(__testing.parseJjChangedFiles("M Overview.md\nA Docs/Guide.md\nThe working copy has no changes.")).toEqual(["Overview.md", "Docs/Guide.md"]);
		expect(__testing.suggestDocsCommitMessage(["Docs/Guide.md"], undefined)).toBe("docs: update docs");
		expect(__testing.suggestDocsCommitMessage(["Overview.md"], undefined)).toBe("docs: update overview");
		expect(__testing.suggestDocsCommitMessage(["Overview.md"], "clarify overview")).toBe("docs: clarify overview");
	});
});

describe("path trajectory telemetry", () => {
	test("classifies obsidian and shell path touches", () => {
		expect(__testing.pathTouchesForToolCall(vault(), "obsidian_read", { path: "Docs/Guide.md#Install" }, root)).toMatchObject([
			{ operation: "read", path: "Docs/Guide.md", role: "source", namespace: "Docs", pathKind: "note" },
		]);
		expect(__testing.pathTouchesForToolCall(vault(), "obsidian_write", { action: "move", path: "Overview.md", to: "Docs/Overview.md" }, root)).toMatchObject([
			{ operation: "write", path: "Overview.md", role: "source" },
			{ operation: "write", path: "Docs/Overview.md", role: "destination" },
		]);
		expect(__testing.pathTouchesForToolCall(vault(), "bash", { command: `cd "${root}" && echo hi > Docs/Guide.md` }, root)).toMatchObject([
			{ operation: "shell_write", path: "Docs/Guide.md", role: "command_arg" },
		]);
	});
});
