import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { StoreEvent, StoreState } from "../improvement/types";
import { appendJsonl, readJsonl } from "./events";

export function emptyStoreState(): StoreState {
  return {
    schemaVersion: 1,
    domains: {},
    feedbackRecords: {},
    candidates: {},
    proposals: {}
  };
}

export function projectEvent(state: StoreState, event: StoreEvent): StoreState {
  const payload = event.payload as any;
  switch (event.type) {
    case "domain.registered":
      if (payload?.domain?.id) state.domains[payload.domain.id] = payload.domain;
      break;
    case "feedback.record.created":
    case "feedback.record.updated":
    case "feedback.record.resolved":
      if (payload?.record?.id) state.feedbackRecords[payload.record.id] = payload.record;
      break;
    case "feedback.evidence.linked":
      if (payload?.record?.id) state.feedbackRecords[payload.record.id] = payload.record;
      if (payload?.proposal?.id) state.proposals[payload.proposal.id] = payload.proposal;
      break;
    case "improvement.candidate.upserted":
      if (payload?.candidate?.id) state.candidates[payload.candidate.id] = payload.candidate;
      break;
    case "improvement.proposal.created":
    case "improvement.proposal.approved":
    case "improvement.proposal.rejected":
    case "improvement.proposal.action_recorded":
    case "improvement.proposal.verified":
    case "improvement.proposal.rolled_back":
      if (payload?.proposal?.id) state.proposals[payload.proposal.id] = payload.proposal;
      if (payload?.candidate?.id) state.candidates[payload.candidate.id] = payload.candidate;
      break;
    case "improvement.proposal.superseded":
      if (payload?.oldProposal?.id) state.proposals[payload.oldProposal.id] = payload.oldProposal;
      if (payload?.newProposal?.id) state.proposals[payload.newProposal.id] = payload.newProposal;
      break;
  }
  return state;
}

export function replayEvents(events: StoreEvent[]): StoreState {
  const state = emptyStoreState();
  for (const event of events) projectEvent(state, event);
  return state;
}

export class JsonImprovementKitBackend {
  constructor(public storeDir: string) {}

  get eventsPath(): string { return `${this.storeDir}/events.jsonl`; }
  get statePath(): string { return `${this.storeDir}/state.json`; }

  async init(): Promise<void> {
    await mkdir(this.storeDir, { recursive: true });
    await this.saveState(await this.loadState());
  }

  async appendEvent(event: StoreEvent): Promise<void> {
    await appendJsonl(this.eventsPath, event);
    const state = await this.loadState();
    projectEvent(state, event);
    await this.saveState(state);
  }

  async readEvents(): Promise<StoreEvent[]> {
    return readJsonl<StoreEvent>(this.eventsPath);
  }

  async replay(): Promise<StoreState> {
    return replayEvents(await this.readEvents());
  }

  async loadState(): Promise<StoreState> {
    try {
      const text = await readFile(this.statePath, "utf8");
      return repairState(JSON.parse(text));
    } catch (error: any) {
      if (error?.code !== "ENOENT") throw error;
      const state = await this.replay();
      await this.saveState(state);
      return state;
    }
  }

  async saveState(state: StoreState): Promise<void> {
    await mkdir(dirname(this.statePath), { recursive: true });
    const tmp = `${this.statePath}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`;
    await writeFile(tmp, `${JSON.stringify(repairState(state), null, 2)}\n`, { mode: 0o600 });
    await rename(tmp, this.statePath);
  }
}

function repairState(value: Partial<StoreState>): StoreState {
  return {
    schemaVersion: 1,
    domains: value.domains ?? {},
    feedbackRecords: value.feedbackRecords ?? {},
    candidates: value.candidates ?? {},
    proposals: value.proposals ?? {}
  };
}
