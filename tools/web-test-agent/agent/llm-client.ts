import type { DraftPlan, Observation } from "../types";

export interface LlmClient {
  refineDraftPlan(input: { draftPlan: DraftPlan; observation?: Observation }): Promise<DraftPlan>;
}

export class NoopLlmClient implements LlmClient {
  async refineDraftPlan(input: { draftPlan: DraftPlan }): Promise<DraftPlan> {
    return input.draftPlan;
  }
}

export function createLlmClient(): LlmClient {
  return new NoopLlmClient();
}
