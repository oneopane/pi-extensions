import { DEFAULT_HANDOFF_VARIANT_ID, getHandoffVariant, type HandoffVariantId } from "./variants";

export type HandoffDelivery = "draft" | "send";

export type ParsedHandoffArgs = {
  variantId: HandoffVariantId;
  variantExplicit: boolean;
  goal: string;
  delivery: HandoffDelivery;
  edit: boolean;
};

export type ParseHandoffArgsResult =
  | { ok: true; value: ParsedHandoffArgs }
  | { ok: false; error: string };

export type ParseHandoffArgsOptions = {
  defaultVariantId?: HandoffVariantId;
};

export function parseHandoffArgs(rawArgs: string, options: ParseHandoffArgsOptions = {}): ParseHandoffArgsResult {
  const tokens = rawArgs.trim().length > 0 ? rawArgs.trim().split(/\s+/) : [];
  let variantId = options.defaultVariantId;
  let explicitVariant = variantId !== undefined;
  let delivery: HandoffDelivery = "draft";
  let explicitEdit: boolean | undefined;
  const goalParts: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    if (token === "--send") {
      delivery = "send";
      continue;
    }
    if (token === "--draft") {
      delivery = "draft";
      continue;
    }
    if (token === "--edit") {
      explicitEdit = true;
      continue;
    }
    if (token === "--no-edit") {
      explicitEdit = false;
      continue;
    }
    if (token === "--variant" || token === "-v") {
      const next = tokens[++i];
      if (!next) return { ok: false, error: `${token} requires a variant (${variantListForUsage()})` };
      const variant = getHandoffVariant(next);
      if (!variant) return { ok: false, error: `Unknown handoff variant: ${next}. Expected one of: ${variantListForUsage()}` };
      variantId = variant.id;
      explicitVariant = true;
      continue;
    }
    if (token.startsWith("--variant=")) {
      const value = token.slice("--variant=".length);
      const variant = getHandoffVariant(value);
      if (!variant) return { ok: false, error: `Unknown handoff variant: ${value}. Expected one of: ${variantListForUsage()}` };
      variantId = variant.id;
      explicitVariant = true;
      continue;
    }
    if (token.startsWith("--")) {
      return { ok: false, error: `Unknown handoff option: ${token}` };
    }

    goalParts.push(token);
  }

  const goal = goalParts.join(" ").trim();
  const resolvedVariantId = variantId ?? DEFAULT_HANDOFF_VARIANT_ID;
  const edit = explicitEdit ?? delivery === "draft";

  return {
    ok: true,
    value: {
      variantId: resolvedVariantId,
      variantExplicit: explicitVariant,
      goal,
      delivery,
      edit,
    },
  };
}

export function parseDirectVariantArgs(rawArgs: string, variantId: HandoffVariantId): ParseHandoffArgsResult {
  return parseHandoffArgs(rawArgs, { defaultVariantId: variantId });
}

export function variantListForUsage(): string {
  return "general, rfc, implementation, research, debug, review, test";
}

export function summarizeUsage(commandName = "handoff"): string {
  if (commandName === "handoff") {
    return `Usage: /handoff [--send|--draft] [--edit|--no-edit] [--variant <${variantListForUsage()}>] <goal>\nGeneric /handoff asks you to choose a variant unless --variant is provided. Use /handoff:<variant> to skip the selector.`;
  }
  return `Usage: /${commandName} [--send|--draft] [--edit|--no-edit] <goal>`;
}
