import type { PromptAssetRef, PromptAssetSource } from "./assets";
import { promptDiagnostic, type PromptRenderDiagnostic } from "./diagnostics";
import type { PromptMaterialFragment } from "./fragments";
import { stableHash, stableStringify } from "./hash";
import { materializePrompt, type PromptRenderContext, type PromptRenderResult, type PromptRenderServices } from "./materializer";
import { CORE_PROMPT_PRIMITIVES, getPromptPrimitive, validatePrimitiveApplication } from "./primitive-registry";
import { mergePrimitiveParams, type PromptPrimitiveApplication, type PromptPrimitiveDefinition, type PromptPrimitiveValidationIssue } from "./primitive-types";
import type { PromptRecipe } from "./recipe-types";
import type { Json } from "./types";

export type DuplicatePrimitiveRenderPolicy = "last-wins" | "render-all";

export interface PromptRecipeRenderOptions {
  /** Registry used to resolve recipe primitive applications. Defaults to the shared core primitive catalog. */
  primitiveRegistry?: readonly PromptPrimitiveDefinition[];
  /** User-selected option values layered above recipe defaults and context options. */
  optionValues?: Record<string, Json>;
  /** Optional render context for recipe fragments. context.options is layered above recipe defaults and below optionValues. */
  context?: PromptRenderContext;
  /** Optional render services for refs/artifacts inside recipe.fragments. */
  services?: PromptRenderServices;
  /** Source metadata supplied by a product-specific loader. */
  source?: PromptAssetSource;
  /** Non-repeatable duplicate primitive policy. Defaults to last-wins. */
  duplicatePrimitivePolicy?: DuplicatePrimitiveRenderPolicy;
  /** Defaults to true. Disabled primitive applications are omitted and diagnosed. */
  includeDisabledPrimitiveDiagnostics?: boolean;
}

export interface RenderedRecipePrimitiveApplication {
  id: string;
  index: number;
  enabled: boolean;
  label: string;
  category: PromptPrimitiveDefinition["category"];
  description: string;
  params: Record<string, Json>;
  paramsHash: string;
  repeatable: boolean;
  improvementGuidance: string;
  downstreamPromptGuidance?: string;
}

export interface PromptRecipeGuidanceSections {
  recipeSummary: string;
  options: string;
  improvementGuidance: string;
  primitiveImprovementGuidance: string;
  downstreamResponseGuidance: string;
  primitiveDownstreamGuidance: string;
}

export interface PromptRecipeRenderResult extends PromptRenderResult {
  recipe: PromptRecipe;
  effectiveOptions: Record<string, Json>;
  sections: PromptRecipeGuidanceSections;
  primitiveApplications: RenderedRecipePrimitiveApplication[];
}

export async function renderRecipeGuidance(recipe: PromptRecipe, options: PromptRecipeRenderOptions = {}): Promise<PromptRecipeRenderResult> {
  const registry = options.primitiveRegistry ?? CORE_PROMPT_PRIMITIVES;
  const effectiveOptions = mergeRecipeRenderOptions(recipe, options.context?.options, options.optionValues);
  const primitiveDiagnostics: PromptRenderDiagnostic[] = [];
  const primitiveApplications = resolveRenderedPrimitiveApplications(recipe.primitives ?? [], registry, {
    duplicatePrimitivePolicy: options.duplicatePrimitivePolicy ?? "last-wins",
    includeDisabledPrimitiveDiagnostics: options.includeDisabledPrimitiveDiagnostics ?? true,
    diagnostics: primitiveDiagnostics,
  });

  const sections: PromptRecipeGuidanceSections = {
    recipeSummary: renderRecipeSummary(recipe),
    options: renderOptionsBlock(effectiveOptions),
    improvementGuidance: renderRecipeImprovementGuidance(recipe),
    primitiveImprovementGuidance: renderPrimitiveImprovementGuidance(primitiveApplications),
    downstreamResponseGuidance: renderRecipeDownstreamResponseGuidance(recipe),
    primitiveDownstreamGuidance: renderPrimitiveDownstreamGuidance(primitiveApplications),
  };

  const fragment = buildRecipeGuidanceFragment(sections, recipe.fragments);
  const renderContext: PromptRenderContext = {
    ...(options.context ?? {}),
    options: Object.keys(effectiveOptions).length > 0 ? effectiveOptions : undefined,
  };
  const materialized = await materializePrompt(fragment, renderContext, options.services ?? {});
  const diagnostics = [...primitiveDiagnostics, ...materialized.diagnostics];
  const rootAsset = { id: recipe.id, assetType: recipe.assetType, ...(options.source ? { source: options.source } : {}) };
  const recipeRef: PromptAssetRef = { id: recipe.id, assetType: recipe.assetType, ...(options.source ? { source: options.source, sha256: options.source.sha256 } : {}) };

  return {
    recipe,
    effectiveOptions,
    sections,
    primitiveApplications,
    text: materialized.text,
    diagnostics,
    manifest: {
      ...materialized.manifest,
      rootAsset,
      assetRefs: [recipeRef, ...materialized.manifest.assetRefs.filter(ref => ref.id !== recipe.id)],
      primitiveApplications: primitiveApplications.map(application => ({
        id: application.id,
        enabled: application.enabled,
        paramsHash: application.paramsHash,
      })),
      diagnostics,
    },
  };
}

export const renderPromptRecipeGuidance = renderRecipeGuidance;

export function mergeRecipeRenderOptions(
  recipe: Pick<PromptRecipe, "defaults">,
  contextOptions?: Record<string, Json>,
  optionValues?: Record<string, Json>,
): Record<string, Json> {
  return {
    ...(recipe.defaults ?? {}),
    ...(contextOptions ?? {}),
    ...(optionValues ?? {}),
  };
}

export function renderRecipeImprovementGuidance(recipe: Pick<PromptRecipe, "improvementGuidance">): string {
  return recipe.improvementGuidance?.trim() ?? "";
}

export function renderRecipeDownstreamResponseGuidance(recipe: Pick<PromptRecipe, "downstreamResponseGuidance">): string {
  return recipe.downstreamResponseGuidance?.trim() ?? "";
}

export function renderOptionsBlock(options: Record<string, Json>): string {
  const entries = Object.entries(options).sort(([left], [right]) => left.localeCompare(right));
  if (entries.length === 0) return "";
  return entries.map(([key, value]) => `- ${key}: ${stableStringify(value)}`).join("\n");
}

function resolveRenderedPrimitiveApplications(
  applications: PromptPrimitiveApplication[],
  registry: readonly PromptPrimitiveDefinition[],
  options: {
    duplicatePrimitivePolicy: DuplicatePrimitiveRenderPolicy;
    includeDisabledPrimitiveDiagnostics: boolean;
    diagnostics: PromptRenderDiagnostic[];
  },
): RenderedRecipePrimitiveApplication[] {
  const prepared = applications.map((value, index) => preparePrimitiveApplication(value, index, registry));
  const lastEnabledNonRepeatableIndex = new Map<string, number>();

  for (const item of prepared) {
    options.diagnostics.push(...item.diagnostics);
    if (!item.application || !item.definition || item.hasErrors || item.application.enabled === false) continue;
    if (!item.definition.repeatable) lastEnabledNonRepeatableIndex.set(item.application.id, item.index);
  }

  const rendered: RenderedRecipePrimitiveApplication[] = [];
  for (const item of prepared) {
    const { application, definition, index } = item;
    if (!application || !definition || item.hasErrors) continue;

    if (application.enabled === false) {
      if (options.includeDisabledPrimitiveDiagnostics) {
        options.diagnostics.push(promptDiagnostic("info", "disabled-primitive", `Primitive '${application.id}' is disabled and was omitted`, { path: `$.primitives[${index}]` }));
      }
      continue;
    }

    const duplicateWinner = lastEnabledNonRepeatableIndex.get(application.id);
    if (!definition.repeatable && duplicateWinner !== undefined && duplicateWinner !== index) {
      options.diagnostics.push(promptDiagnostic(
        "warning",
        "duplicate-primitive-id",
        `Duplicate non-repeatable primitive '${application.id}' was omitted; application at index ${duplicateWinner} wins`,
        { path: `$.primitives[${index}]` },
      ));
      if (options.duplicatePrimitivePolicy === "last-wins") continue;
    }

    const params = mergePrimitiveParams(definition, application);
    rendered.push({
      id: application.id,
      index,
      enabled: true,
      label: definition.label,
      category: definition.category,
      description: definition.description,
      params,
      paramsHash: stableHash(params),
      repeatable: Boolean(definition.repeatable),
      improvementGuidance: definition.improvementGuidance.trim(),
      ...(definition.downstreamPromptGuidance?.trim() ? { downstreamPromptGuidance: definition.downstreamPromptGuidance.trim() } : {}),
    });
  }

  return rendered;
}

function preparePrimitiveApplication(
  value: PromptPrimitiveApplication,
  index: number,
  registry: readonly PromptPrimitiveDefinition[],
): {
  index: number;
  application?: PromptPrimitiveApplication;
  definition?: PromptPrimitiveDefinition;
  diagnostics: PromptRenderDiagnostic[];
  hasErrors: boolean;
} {
  const result = validatePrimitiveApplication(value, registry, `$.primitives[${index}]`);
  const application = result.application;
  const definition = application ? getPromptPrimitive(application.id, registry) : undefined;
  return {
    index,
    application,
    definition,
    diagnostics: result.issues.map(primitiveIssueToDiagnostic),
    hasErrors: result.issues.some(issue => issue.severity === "error"),
  };
}

function primitiveIssueToDiagnostic(issue: PromptPrimitiveValidationIssue): PromptRenderDiagnostic {
  return promptDiagnostic(
    issue.severity,
    issue.code,
    issue.message,
    { path: issue.path, refId: issue.primitiveId },
  );
}

function renderRecipeSummary(recipe: PromptRecipe): string {
  return [
    `ID: ${recipe.id}`,
    `Label: ${recipe.label ?? recipe.id}`,
    recipe.description ? `Description: ${recipe.description}` : "",
    recipe.tags?.length ? `Tags: ${recipe.tags.join(", ")}` : "",
    recipe.selectionHints?.length ? `Selection hints: ${recipe.selectionHints.join(", ")}` : "",
    recipe.deliverable ? `Deliverable: ${recipe.deliverable.kind}${recipe.deliverable.format ? ` (${recipe.deliverable.format})` : ""}` : "",
    recipe.target?.defaultProfile ? `Target profile: ${recipe.target.defaultProfile}` : "",
  ].filter(Boolean).join("\n");
}

function renderPrimitiveImprovementGuidance(applications: RenderedRecipePrimitiveApplication[]): string {
  return applications
    .filter(application => application.improvementGuidance.trim())
    .map(application => renderPrimitiveGuidanceBlock(application, application.improvementGuidance))
    .join("\n\n");
}

function renderPrimitiveDownstreamGuidance(applications: RenderedRecipePrimitiveApplication[]): string {
  return applications
    .filter(application => application.downstreamPromptGuidance?.trim())
    .map(application => renderPrimitiveGuidanceBlock(application, application.downstreamPromptGuidance!))
    .join("\n\n");
}

function renderPrimitiveGuidanceBlock(application: RenderedRecipePrimitiveApplication, guidance: string): string {
  return [
    `### ${application.id} — ${application.label}`,
    `Category: ${application.category}`,
    application.description ? `Description: ${application.description}` : "",
    renderOptionsBlock(application.params) ? `Params:\n${renderOptionsBlock(application.params)}` : "",
    "Guidance:",
    guidance.trim(),
  ].filter(Boolean).join("\n");
}

function buildRecipeGuidanceFragment(sections: PromptRecipeGuidanceSections, recipeFragments: PromptMaterialFragment[] | undefined): PromptMaterialFragment {
  const fragments: PromptMaterialFragment[] = [
    section("Recipe metadata", sections.recipeSummary),
    section("Selected options and defaults", sections.options),
    section("Recipe improvement guidance", sections.improvementGuidance),
    section("Primitive improvement guidance", sections.primitiveImprovementGuidance),
    section("Recipe downstream response guidance", sections.downstreamResponseGuidance),
    section("Primitive downstream prompt guidance", sections.primitiveDownstreamGuidance),
    recipeFragments?.length ? { kind: "section", title: "Recipe fragments", fragments: recipeFragments } : undefined,
  ].filter((fragment): fragment is PromptMaterialFragment => Boolean(fragment));

  return { kind: "compose", fragments };
}

function section(title: string, text: string): PromptMaterialFragment | undefined {
  if (!text.trim()) return undefined;
  return { kind: "section", title, fragments: [{ kind: "text", text }] };
}
