import { serviceContext } from "../../src/services";
import { MeshStore } from "../../src/store";
import { buildPamWorkflowPreview, runPamWorkflowTypeScript } from "../../src/workflows";

const store = new MeshStore();
const ctx = serviceContext(store);

const source = `export default async function run(ctx) {
  return await ctx.flow.call("repo-summarizer", { task: ctx.input.task });
}`;

const preview = await buildPamWorkflowPreview(ctx, source);
console.log(preview.flowShape, preview.agents);

if (preview.ok) {
  const result = await runPamWorkflowTypeScript(ctx, source, { input: { task: "Summarize this repository" } });
  console.log(result.status, result.output);
}
