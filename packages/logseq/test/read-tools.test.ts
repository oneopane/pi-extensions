import { describe, expect, test } from "bun:test";
import registerLogseqExtension from "../index";

describe("Logseq read tools", () => {
  test("registers Phase 1 read/search tools", () => {
    const tools: Array<{ name: string }> = [];
    const commands: string[] = [];
    registerLogseqExtension({
      registerTool(tool: { name: string }) {
        tools.push(tool);
      },
      registerCommand(name: string) {
        commands.push(name);
      },
    } as any);

    expect(tools.map((tool) => tool.name).slice(0, 8)).toEqual([
      "logseq_graph_info",
      "logseq_list_pages",
      "logseq_list_journals",
      "logseq_read_page",
      "logseq_get_page_blocks",
      "logseq_search_blocks",
      "logseq_read_journal",
      "logseq_search",
    ]);
    expect(commands).toEqual(["logseq"]);
  });
});
