import { complete, type AssistantMessage, type Message } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { buildSessionContext, convertToLlm, serializeConversation } from "@earendil-works/pi-coding-agent";
import { parseDirectVariantArgs, parseHandoffArgs, summarizeUsage, type ParsedHandoffArgs } from "./args";
import { buildHandoffGenerationPrompt, buildHandoffSystemPrompt, makeSessionName } from "./prompt";
import { HANDOFF_VARIANTS, getRequiredHandoffVariant, type HandoffVariant, type HandoffVariantId } from "./variants";

export default function registerHandoffExtension(pi: ExtensionAPI) {
  pi.registerCommand("handoff", {
    description: "Create a variant-aware handoff prompt in a fresh session",
    getArgumentCompletions: (prefix: string) => getHandoffArgumentCompletions(prefix),
    handler: async (args, ctx) => runHandoffCommand(pi, args, ctx),
  });

  for (const variant of HANDOFF_VARIANTS) {
    pi.registerCommand(variant.command, {
      description: variant.description,
      handler: async (args, ctx) => runHandoffCommand(pi, args, ctx, variant.id),
    });
  }
}

async function runHandoffCommand(
  _pi: ExtensionAPI,
  args: string,
  ctx: ExtensionCommandContext,
  directVariantId?: HandoffVariantId,
): Promise<void> {
  const notify = createNotifier(ctx);
  const parsed = directVariantId ? parseDirectVariantArgs(args, directVariantId) : parseHandoffArgs(args);

  if (!parsed.ok) {
    notify(parsed.error, "error");
    return;
  }

  const input = await resolveInteractiveGaps(parsed.value, ctx, directVariantId);
  if (!input) {
    notify(directVariantId ? summarizeUsage(`handoff:${directVariantId}`) : summarizeUsage(), "warning");
    return;
  }

  const variant = getRequiredHandoffVariant(input.variantId);
  if (!ctx.model) {
    notify("No model selected", "error");
    return;
  }
  if (!ctx.hasUI && input.delivery === "draft") {
    notify("Draft handoff requires interactive UI. Use --send for non-interactive handoff.", "error");
    return;
  }

  await ctx.waitForIdle();

  const currentSessionFile = ctx.sessionManager.getSessionFile();
  const conversationText = getSerializedConversation(ctx);

  let generatedPrompt: string;
  try {
    setStatus(ctx, `Generating ${variant.id} handoff…`);
    notify(`Generating ${variant.label} handoff...`, "info");
    generatedPrompt = await generateHandoffPrompt({
      variant,
      goal: input.goal,
      conversationText,
      ctx,
      currentSessionFile,
    });
  } catch (error) {
    notify(`Handoff generation failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    return;
  } finally {
    setStatus(ctx, undefined);
  }

  const promptToUse = await maybeEditPrompt(generatedPrompt, input, variant, ctx);
  if (promptToUse === undefined) {
    notify("Handoff cancelled", "info");
    return;
  }

  const sessionName = makeSessionName(variant, input.goal);
  const result = await ctx.newSession({
    parentSession: currentSessionFile,
    setup: async (sessionManager) => {
      sessionManager.appendSessionInfo(sessionName);
    },
    withSession: async (replacementCtx) => {
      if (input.delivery === "send") {
        await replacementCtx.sendUserMessage(promptToUse);
        replacementCtx.ui?.notify?.("Handoff sent to the new session.", "info");
        return;
      }

      replacementCtx.ui?.setEditorText?.(promptToUse);
      replacementCtx.ui?.notify?.("Handoff ready in a new session. Review and submit when ready.", "info");
    },
  });

  if (result.cancelled) {
    notify("New session cancelled", "info");
  }
}

async function resolveInteractiveGaps(
  parsed: ParsedHandoffArgs,
  ctx: ExtensionCommandContext,
  directVariantId?: HandoffVariantId,
): Promise<ParsedHandoffArgs | null> {
  let variantId = parsed.variantId;
  let goal = parsed.goal;

  if (!directVariantId && !parsed.variantExplicit) {
    if (!ctx.hasUI) return null;
    const selected = await ctx.ui.select("Choose handoff variant", HANDOFF_VARIANTS.map((variant) => variantChoiceLabel(variant)));
    if (!selected) return null;
    const selectedVariant = HANDOFF_VARIANTS.find((variant) => variantChoiceLabel(variant) === selected);
    if (selectedVariant) variantId = selectedVariant.id;
  }

  if (!goal && ctx.hasUI) {
    const entered = await ctx.ui.input("Goal or task for the new session", "e.g. implement phase one of the plan");
    goal = entered?.trim() ?? "";
  }

  if (!goal) return null;
  return { ...parsed, variantId, goal };
}

function variantChoiceLabel(variant: HandoffVariant): string {
  return `${variant.id} — ${variant.label}`;
}

async function maybeEditPrompt(
  generatedPrompt: string,
  input: ParsedHandoffArgs,
  variant: HandoffVariant,
  ctx: ExtensionCommandContext,
): Promise<string | undefined> {
  if (!input.edit || !ctx.hasUI) return generatedPrompt;
  return ctx.ui.editor(`Edit ${variant.id} handoff prompt`, generatedPrompt);
}

function getSerializedConversation(ctx: ExtensionCommandContext): string {
  const sessionContext = buildSessionContext(ctx.sessionManager.getBranch());
  const llmMessages = convertToLlm(sessionContext.messages);
  return serializeConversation(llmMessages);
}

async function generateHandoffPrompt(input: {
  variant: HandoffVariant;
  goal: string;
  conversationText: string;
  ctx: ExtensionCommandContext;
  currentSessionFile?: string;
}): Promise<string> {
  const { ctx } = input;
  if (!ctx.model) throw new Error("No model selected");

  const auth = await ctx.modelRegistry.getApiKeyAndHeaders(ctx.model);
  if (!auth.ok || !auth.apiKey) {
    throw new Error(auth.ok ? `No API key for ${ctx.model.provider}` : auth.error);
  }

  const userMessage: Message = {
    role: "user",
    content: [
      {
        type: "text",
        text: buildHandoffGenerationPrompt({
          variant: input.variant,
          goal: input.goal,
          conversationText: input.conversationText,
          cwd: ctx.cwd,
          currentSessionFile: input.currentSessionFile,
        }),
      },
    ],
    timestamp: Date.now(),
  };

  const response = await complete(
    ctx.model,
    { systemPrompt: buildHandoffSystemPrompt(), messages: [userMessage] },
    { apiKey: auth.apiKey, headers: auth.headers, maxTokens: getGenerationMaxTokens(ctx.model) },
  );

  if (response.stopReason === "error") {
    throw new Error(response.errorMessage || "model returned an error");
  }
  if (response.stopReason === "aborted") {
    throw new Error("model request was aborted");
  }
  if (response.stopReason === "toolUse") {
    throw new Error("model tried to use a tool while generating the handoff");
  }

  const text = assistantText(response).trim();
  if (!text) throw new Error("model returned an empty handoff prompt");
  return text;
}

function assistantText(message: AssistantMessage): string {
  return message.content
    .filter((block): block is { type: "text"; text: string } => block.type === "text")
    .map((block) => block.text)
    .join("\n");
}

function getGenerationMaxTokens(model: { maxTokens?: number }): number {
  const modelLimit = typeof model.maxTokens === "number" && model.maxTokens > 0 ? model.maxTokens : 12_000;
  return Math.min(modelLimit, 12_000);
}

function createNotifier(ctx: ExtensionCommandContext): (message: string, level: "info" | "warning" | "error") => void {
  return (message, level) => {
    ctx.ui?.notify?.(message, level);
  };
}

function setStatus(ctx: ExtensionCommandContext, message: string | undefined): void {
  if (!ctx.hasUI) return;
  ctx.ui?.setStatus?.("handoff", message);
}

function getHandoffArgumentCompletions(prefix: string): Array<{ value: string; label: string; description?: string }> | null {
  const trimmed = prefix.trimStart().toLowerCase();
  if (trimmed.includes(" ")) return null;
  const matches = HANDOFF_VARIANTS.filter(
    (variant) => variant.id.startsWith(trimmed) || variant.aliases.some((alias) => alias.startsWith(trimmed)),
  );
  if (matches.length === 0) return null;
  return matches.map((variant) => ({ value: variant.id, label: variant.id, description: variant.label }));
}
