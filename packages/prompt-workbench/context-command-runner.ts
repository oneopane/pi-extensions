import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { buildPromptContextBundle, renderPromptContextBundle } from "@oneopane/shared/prompt/context";
import type { PromptContextBuildOptions, PromptContextBundle, PromptContextFileServices } from "@oneopane/shared/prompt/context";
import { createPromptContextFileServices } from "./context-export-sources";
import type { ContextCommandEntry } from "./context-command-commands";
import type { LoadedContextCommandSpec } from "./context-command-loader";
import type { PromptContextCommandExportSpec } from "./context-export-types";

export interface ContextCommandRunResult {
  commandName: string;
  specId: string;
  prompt: string;
  bundle: PromptContextBundle;
}

export interface ContextCommandRunnerOptions {
  services?: PromptContextFileServices;
  now?: () => Date;
}

export async function runContextCommand(
  pi: ExtensionAPI,
  entry: ContextCommandEntry | LoadedContextCommandSpec | PromptContextCommandExportSpec,
  args: string,
  ctx: ExtensionCommandContext,
  options: ContextCommandRunnerOptions = {},
): Promise<ContextCommandRunResult> {
  await ctx.waitForIdle();
  const spec = specFromEntry(entry);
  const commandName = commandNameFromEntry(entry, spec);
  const cwd = ctx.cwd ?? process.cwd();
  const now = (options.now ?? (() => new Date()))();
  const services = options.services ?? createPromptContextFileServices(cwd);
  const buildOptions = buildOptionsForSpec(spec, cwd, now);
  const bundle = await buildPromptContextBundle(spec.context.sources, buildOptions, services);
  const prompt = renderContextCommandPrompt(spec, args, bundle);

  await pi.sendMessage({
    customType: "prompt-workbench:context-command",
    content: prompt,
    display: true,
    details: {
      commandName,
      specId: spec.id,
      title: spec.title,
      executionAllowed: false,
      preparationBoundary: "preview-only-no-auto-submit",
      runtimeArgsIncluded: Boolean(args.trim()) && spec.prompt.argumentInsertion !== "none",
      contextBundle: {
        id: bundle.id,
        schemaVersion: bundle.schemaVersion,
        outputSha256: bundle.render?.sha256 ?? bundle.provenance.outputSha256,
        outputBytes: bundle.render?.byteLength ?? bundle.provenance.outputBytes,
        sourceCount: bundle.sources.length,
        omittedCount: bundle.omittedSources.length,
        diagnostics: bundle.diagnostics,
        sources: bundle.sources.map(source => ({ id: source.id, kind: source.kind, path: source.path, freshness: source.provenance.freshness, sha256: source.provenance.sha256 ?? source.provenance.contentSha256 ?? source.provenance.excerptSha256, truncated: source.truncated })),
        omittedSources: bundle.omittedSources,
      },
    },
  }, { triggerTurn: false });

  if (ctx.hasUI) ctx.ui.notify(`Prepared /${commandName} preview. No prompt was submitted.`, "info");
  return { commandName, specId: spec.id, prompt, bundle };
}

export function renderContextCommandPrompt(spec: PromptContextCommandExportSpec, args: string, bundle: PromptContextBundle): string {
  const runtimeArgs = args.trim();
  const renderedContext = bundle.render?.text ?? renderPromptContextBundle(bundle, spec.context.renderOptions).text;
  const runtimeSection = runtimeArgs
    ? [`## Runtime arguments`, "", runtimeArgs].join("\n")
    : [`## Runtime arguments`, "", "_No runtime arguments supplied._"].join("\n");
  const contextSection = [`## Rebuilt context evidence`, "", renderedContext || "_No context evidence was rebuilt._"].join("\n");
  const promptBody = spec.prompt.text.trimEnd();

  const sections = [
    `# ${spec.title}`,
    "",
    "> Prepared by Prompt Workbench dynamic context command. This preview is inert and was not submitted automatically.",
    spec.description ? `> ${spec.description}` : undefined,
    "",
  ].filter((line): line is string => line !== undefined);

  if (spec.prompt.argumentInsertion === "prepend-section") {
    sections.push(runtimeSection, "", "## Prepared prompt", "", promptBody, "", contextSection);
  } else if (spec.prompt.argumentInsertion === "none") {
    sections.push("## Prepared prompt", "", promptBody, "", contextSection);
    if (runtimeArgs) sections.push("", "## Ignored runtime arguments", "", "Runtime arguments were supplied but this command spec sets argumentInsertion=none.");
  } else {
    sections.push("## Prepared prompt", "", promptBody, "", runtimeSection, "", contextSection);
  }

  sections.push("", "## Rebuild provenance", "", `- spec id: ${spec.id}`, `- context mode: ${spec.context.mode}`, `- context sources included: ${bundle.sources.length}`, `- context sources omitted: ${bundle.omittedSources.length}`, `- execution allowed: false`);
  return `${sections.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

function buildOptionsForSpec(spec: PromptContextCommandExportSpec, cwd: string, now: Date): PromptContextBuildOptions {
  const buildOptions = spec.context.buildOptions ?? {};
  return {
    ...buildOptions,
    root: buildOptions.root ?? cwd,
    title: buildOptions.title ?? `${spec.title} context`,
    renderer: {
      ...spec.context.renderOptions,
      ...(buildOptions.renderer ?? {}),
    },
    generatedAt: now.toISOString(),
  };
}

function specFromEntry(entry: ContextCommandEntry | LoadedContextCommandSpec | PromptContextCommandExportSpec): PromptContextCommandExportSpec {
  if ("loaded" in entry) return entry.loaded.spec;
  if ("spec" in entry) return entry.spec;
  return entry;
}

function commandNameFromEntry(entry: ContextCommandEntry | LoadedContextCommandSpec | PromptContextCommandExportSpec, spec: PromptContextCommandExportSpec): string {
  if ("commandName" in entry) return entry.commandName;
  return spec.command.name;
}
