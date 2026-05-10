import type { DraftPlan, Observation } from "../types";

export interface ConfidenceResult {
  score: number;
  reviewRequired: boolean;
  reasons: string[];
}

export function estimatePlanConfidence(draft: DraftPlan, observation?: Observation): ConfidenceResult {
  const reasons: string[] = [];
  const stepScores = draft.draftSteps.map((step) => step.confidence);
  const averageStepConfidence = stepScores.length === 0
    ? 0
    : stepScores.reduce((sum, score) => sum + score, 0) / stepScores.length;
  let score = averageStepConfidence;

  if (draft.unresolvedIntents.length > 0) {
    reasons.push(`${draft.unresolvedIntents.length} unresolved intents`);
    score -= 0.25;
  }
  if (draft.draftSteps.some((step) => step.reviewRequired)) {
    reasons.push("low-confidence draft steps require review");
    score -= 0.1;
  }
  if (observation && observation.interactiveElements.length === 0) {
    reasons.push("page observation has no interactive elements");
    score -= 0.1;
  }

  const normalized = Math.max(0, Math.min(1, Number(score.toFixed(3))));
  return {
    score: normalized,
    reviewRequired: normalized < 0.8 || draft.reviewRequired,
    reasons
  };
}
