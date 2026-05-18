import type { ImprovementActionRunner } from "../types";

export class ActionRunnerRegistry {
  private runners = new Map<string, ImprovementActionRunner>();

  register(runner: ImprovementActionRunner): void {
    if (!runner.id?.trim()) throw new Error("Action runner id is required");
    if (!runner.label?.trim()) throw new Error(`Action runner ${runner.id} requires label`);
    this.runners.set(runner.id, runner);
  }

  list(filter: { domain?: string } = {}): ImprovementActionRunner[] {
    return [...this.runners.values()]
      .filter(runner => !filter.domain || !runner.domain || runner.domain === filter.domain)
      .sort((a, b) => a.id.localeCompare(b.id));
  }
}
