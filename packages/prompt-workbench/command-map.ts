export const PROMPT_COMMAND_TO_TEMPLATE: Record<string, string> = {
  "prompt:improve": "coding-agent-request",
  "prompt:agent": "coding-agent-request",
  "prompt:prd": "prd",
  "prompt:dictation": "dictation-cleanup",
  "prompt:concise": "concise-instruction",
  "prompt:criteria": "acceptance-criteria",
  "prompt:questions": "questions-assumptions",
  "prompt:analyze": "first-principles-analysis",
  "prompt:design": "design-architecture-request",
  "prompt:investigate": "read-only-investigation",
};

export const PROMPT_PRESET_COMMANDS = Object.keys(PROMPT_COMMAND_TO_TEMPLATE);

export function getTemplateIdForCommand(commandName: string): string | undefined {
  return PROMPT_COMMAND_TO_TEMPLATE[commandName];
}
