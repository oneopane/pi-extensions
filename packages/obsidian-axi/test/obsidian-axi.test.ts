import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { __testing } from "../index";

let root: string;
const vault = () => ({ id: "test", path: root });

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "obsidian-axi-"));
	mkdirSync(join(root, "Docs"), { recursive: true });
	writeFileSync(join(root, "Overview.md"), "# Overview\n\nSee [[Docs/Guide#Install]] and [[Docs/Guide#Missing]].\n", "utf-8");
	writeFileSync(join(root, "Docs", "Guide.md"), "# Guide\n\n## Install\nSteps.\n", "utf-8");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("vault-relative and heading refs", () => {
	test("accepts safe path#Heading refs and rejects unsafe paths", () => {
		expect(__testing.parseNoteRef("Docs/Guide.md#Install")).toEqual({ path: "Docs/Guide.md", heading: "Install" });
		expect(__testing.isVaultRelative("Docs/Guide.md#Install")).toBe(true);
		expect(__testing.isVaultRelative("../Guide.md#Install")).toBe(false);
		expect(__testing.isVaultRelative("/tmp/Guide.md#Install")).toBe(false);
	});

	test("validates wikilink heading targets", () => {
		const text = "[[Docs/Guide#Install]]\n[[Docs/Guide#Missing]]\n[[Missing#Nope]]";
		const issues = __testing.headingLinkIssuesFromPage(vault(), "Overview.md", text);
		expect(issues).toEqual([
			{ path: "Overview.md", line: 2, target: "Docs/Guide", heading: "Missing", issue: "missing_heading" },
			{ path: "Overview.md", line: 3, target: "Missing", heading: "Nope", issue: "missing_page" },
		]);
	});
});

describe("bash write protection", () => {
	test("detects echo/printf redirections into the vault", () => {
		expect(__testing.isMutatingBash(`echo hi > "${join(root, "Overview.md")}"`)).toBe(true);
		expect(__testing.commandTouchesVault(vault(), `echo hi > "${join(root, "Overview.md")}"`)).toBe(true);
		expect(__testing.isMutatingBash(`printf hi >> Docs/Guide.md`)).toBe(true);
		expect(__testing.commandTouchesVault(vault(), `cd "${root}" && printf hi >> Docs/Guide.md`)).toBe(true);
	});

	test("does not flag harmless stderr redirection", () => {
		expect(__testing.isMutatingBash("rg foo 2>/dev/null")).toBe(false);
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
