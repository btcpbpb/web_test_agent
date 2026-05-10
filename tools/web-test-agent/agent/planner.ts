import { readFile } from "node:fs/promises";
import path from "node:path";
import { compileDraftPlan } from "../compiler";
import type { DraftPlan, Observation, TestPlan } from "../types";
import { createLlmClient, type LlmClient } from "./llm-client";

export interface PlannerInput {
  casePath?: string;
  planPath?: string;
  baseUrl?: string;
  observation?: Observation;
  llmClient?: LlmClient;
}

export async function createDraftPlan(input: PlannerInput): Promise<DraftPlan> {
  if (input.planPath) {
    const plan = JSON.parse(await readFile(path.resolve(input.planPath), "utf8")) as TestPlan;
    return fromPlan(plan, input.observation);
  }

  if (!input.casePath) {
    throw new Error("Provide --case <case.md> or --plan <plan.json>.");
  }

  const source = await readFile(path.resolve(input.casePath), "utf8");
  const draft = compileDraftPlan(source, {
    baseUrl: input.baseUrl,
    owner: "agent",
    priority: "P2",
    stability: "experimental",
    tags: ["agent-draft"],
    environments: ["local"],
    input: input.casePath
  });
  return (input.llmClient ?? createLlmClient()).refineDraftPlan({ draftPlan: draft, observation: input.observation });
}

function fromPlan(plan: TestPlan, observation?: Observation): DraftPlan {
  return {
    schema: "web-test-agent.draft-plan.v1",
    id: plan.id,
    title: plan.title,
    baseUrl: plan.baseUrl,
    tags: plan.tags,
    owner: plan.owner,
    priority: plan.priority,
    stability: plan.stability,
    environments: plan.environments,
    dataRequirements: plan.dataRequirements,
    createdFrom: plan.createdFrom,
    draftSteps: plan.steps.map((step, index) => ({
      index: index + 1,
      source: `${step.action} ${step.target ?? step.value ?? ""}`.trim(),
      candidate: step,
      confidence: observation ? 0.95 : 0.9,
      reviewRequired: false
    })),
    unresolvedIntents: [],
    candidatePlan: plan,
    reviewRequired: false
  };
}
