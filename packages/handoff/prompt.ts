import type { HandoffVariant } from "./variants";

export type HandoffGenerationInput = {
  variant: HandoffVariant;
  goal: string;
  conversationText: string;
  cwd: string;
  currentSessionFile?: string;
};

export function buildHandoffSystemPrompt(): string {
  return `You are a handoff compiler for Pi coding-agent sessions.

Your job is to transform a prior conversation plus the user's next-session goal into ONE self-contained Markdown prompt for a fresh AI coding session.

Rules:
- Output only the prompt for the next session. Do not include preamble, analysis, code fences, or commentary.
- The next session will not have access to the source conversation.
- Preserve task-relevant decisions, constraints, file paths, symbols, commands, tool outputs, risks, and unknowns.
- Use only the supplied source conversation and goal. Do not invent facts, paths, symbols, commands, or user decisions.
- Clearly distinguish confirmed facts, user decisions, inferred conclusions, assumptions, and open questions.
- If information is missing, say so briefly and give the smallest verification step for the next session.
- Prefer concise, implementation-useful detail over transcript recap.
- Include exact file paths and symbols when known.
- Preserve rejected alternatives and why when they matter.
- Avoid broad exploration instructions unless the handoff evidence is incomplete or contradicted by code.
- Make the prompt directly actionable for the requested handoff variant.`;
}

export function buildHandoffGenerationPrompt(input: HandoffGenerationInput): string {
  const sessionFile = input.currentSessionFile ?? "(current session is not persisted or path is unknown)";
  const conversationText = input.conversationText.trim() || "(No prior conversation messages were available. Build a goal-only handoff and mark missing context as unknown.)";

  return `## Handoff Variant

- id: ${input.variant.id}
- label: ${input.variant.label}
- next-session role: ${input.variant.nextAgentRole}
- objective type: ${input.variant.objectiveNoun}
- primary outcome: ${input.variant.primaryOutcome}

## User's Goal For The Fresh Session

${input.goal || "(No explicit goal was provided.)"}

## Current Session Metadata

- current working directory: ${input.cwd}
- parent session file: ${sessionFile}

## Artifact Instructions For This Variant

${renderBulletList(input.variant.artifactInstructions)}

## Required Sections In The Generated Prompt

The generated prompt must include these Markdown sections, in a sensible order:

${renderBulletList(input.variant.requiredSections)}

## Required Behavior To Instruct The Next Session To Follow

${renderBulletList(input.variant.behaviorInstructions)}

## Required Final Response Instructions For The Next Session

${renderBulletList(input.variant.finalResponseInstructions)}

## General Constraints To Include In The Generated Prompt

- Verify supplied handoff evidence against the codebase before relying on it.
- Read required files first, then fill gaps surgically.
- Avoid probably irrelevant areas unless new evidence makes them relevant.
- Prefer existing project patterns and extension points.
- Preserve unrelated user changes.
- Do not commit unless explicitly asked.
- Ask blocking clarification questions before risky work if critical requirements are missing.
- Optimize for autonomous or semi-autonomous coding agents.

## Source Conversation

<conversation>
${conversationText}
</conversation>

Now generate the final next-session prompt as Markdown only.`;
}

export function renderBulletList(items: readonly string[]): string {
  if (items.length === 0) return "- (none)";
  return items.map((item) => `- ${item}`).join("\n");
}

export function makeSessionName(variant: HandoffVariant, goal: string): string {
  const normalized = goal.replace(/\s+/g, " ").trim();
  const suffix = normalized.length > 0 ? `: ${truncate(normalized, 54)}` : "";
  return `Handoff ${variant.id}${suffix}`;
}

function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}
