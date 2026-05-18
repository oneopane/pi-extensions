import { describe, expect, test } from "bun:test";
import { DurableObservationService, InMemoryPamExecutionLog, buildDurableExecutionIndex, modelVisibleObservationMessage, observationPayload, renderObservationCompact, renderObservationExpanded } from "../src/kernel";

describe("durable observation envelopes", () => {
  test("records metadata-only observations with raw outputs represented as refs", async () => {
    const log = new InMemoryPamExecutionLog();
    const observations = new DurableObservationService(log);
    await log.append("pam.program_run.started", { programRunId: "pr-observe", programId: "demo" }, { eventId: "evt-start", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "pr-observe" } });

    await observations.record("pr-observe", {
      observationId: "obs-1",
      nodeRunId: "node-1",
      status: "partial",
      summary: "Child run produced a large report.",
      refs: ["run:child"],
      artifactRefs: ["artifact:report-1"],
      contextRefs: ["contextHandle:ctx-1"],
      rawOutputRefs: ["artifact:raw-output-1"],
      childInvocationIds: ["inv-1"],
      omittedBytes: 2048,
      confidence: 0.75,
      metadata: { reducer: "child-summary" },
      timestamp: "2026-01-01T00:00:01.000Z"
    });

    const events = await log.read({ eventTypePrefix: "pam.observation." });
    expect(JSON.stringify(events[0].payload)).not.toContain("raw output body");
    expect((events[0].payload as any).rawOutput).toBeUndefined();

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    const observation = index.observationsById.get("obs-1")!;
    expect(observation.status).toBe("partial");
    expect(observation.refs).toEqual(["run:child", "artifact:report-1", "contextHandle:ctx-1", "artifact:raw-output-1"]);
    expect(observation.rawOutputRefs).toEqual(["artifact:raw-output-1"]);
    expect(index.programRunsById.get("pr-observe")?.observationIds).toEqual(["obs-1"]);
    expect(index.timelineByRef.get("observation:obs-1")?.map(event => event.eventType)).toEqual(["pam.observation.created"]);
  });

  test("creates model-visible summaries only when explicitly requested", async () => {
    const log = new InMemoryPamExecutionLog();
    const observations = new DurableObservationService(log);
    const silent = await observations.record("pr-summary", { observationId: "obs-silent", summary: "Internal metadata only", rawOutputRefs: ["artifact:raw"] });
    const visible = await observations.record("pr-summary", { observationId: "obs-visible", summary: "Detailed internal note", modelVisibleSummary: "Compact safe summary", refs: ["artifact:a1"], omittedBytes: 99 });

    expect(modelVisibleObservationMessage(silent)).toBeUndefined();
    expect(modelVisibleObservationMessage(visible)).toEqual({ role: "custom", customType: "pam.observation.summary", content: "Compact safe summary", details: { observationId: "obs-visible", refs: ["artifact:a1"], omittedBytes: 99 } });
  });

  test("renders compact and expanded observation projections", async () => {
    const log = new InMemoryPamExecutionLog();
    const observations = new DurableObservationService(log);
    await observations.record("pr-render", { observationId: "obs-render", status: "ok", summary: "Rendered", refs: ["artifact:a", "contextHandle:c", "run:r", "extra:x"], rawOutputRefs: ["artifact:raw"], omittedBytes: 12 });
    const observation = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." })).observationsById.get("obs-render")!;

    expect(renderObservationCompact(observation)).toContain("obs-render ok: Rendered");
    expect(renderObservationCompact(observation)).toContain("+2 more");
    expect(renderObservationExpanded(observation)).toContain("raw output refs: artifact:raw");
  });

  test("normalizes observation payload refs without raw output fields", () => {
    const payload = observationPayload({ refs: ["run:r"], artifactRefs: ["artifact:a"], contextRefs: ["contextHandle:c"], rawOutputRefs: ["artifact:raw"] }) as any;
    expect(payload.refs).toEqual(["run:r", "artifact:a", "contextHandle:c", "artifact:raw"]);
    expect("rawOutput" in payload).toBe(false);
  });
});
