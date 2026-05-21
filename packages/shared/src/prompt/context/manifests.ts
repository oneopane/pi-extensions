import type { PromptContextBundle, PromptContextBundleManifest } from "./types";

export function contextBundleManifest(bundle: PromptContextBundle): PromptContextBundleManifest {
  return {
    ...bundle.manifest,
    outputSha256: bundle.render?.sha256 ?? bundle.manifest.outputSha256,
    outputBytes: bundle.render?.byteLength ?? bundle.manifest.outputBytes,
    sourceRecords: bundle.sources.map(({ content: _content, renderedContent: _renderedContent, ...source }) => source),
    omittedSourceRecords: bundle.omittedSources,
    diagnostics: bundle.diagnostics,
  };
}
