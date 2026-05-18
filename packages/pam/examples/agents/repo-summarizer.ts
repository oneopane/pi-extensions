import { defineAgent, prompt, z } from "../../src/sdk";

export default defineAgent({
  id: "repo-summarizer",
  description: "Summarizes repository structure and important files.",
  input: z.object({ task: z.string(), focus: z.optional(z.string()) }),
  output: z.object({
    summary: z.string(),
    importantFiles: z.array(z.string()),
    uncertainties: z.array(z.string()),
  }),
  defaults: { policy: "read-only", thinkingLevel: "off" },
  system: prompt.text("You are a precise repository summarizer. Cite files and state uncertainty."),
  task: (ctx: any) => `Task: ${ctx.input.task}\nFocus: ${ctx.input.focus ?? "general architecture"}`,
});
