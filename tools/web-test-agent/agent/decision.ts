import type { DraftPlan, Observation } from "../types";
import { canPromoteDraftPlan } from "../compiler";
import { estimatePlanConfidence, type ConfidenceResult } from "./confidence";

export type AgentDecisionAction = "dry_run" | "execute" | "review_required";

export interface AgentDecision {
  action: AgentDecisionAction;
  confidence: ConfidenceResult;
  promoteAllowed: boolean;
  reason: string;
}

export function decideNextAction(input: {
  draftPlan: DraftPlan;
  observation?: Observation;
  dryRun: boolean;
}): AgentDecision {
  const confidence = estimatePlanConfidence(input.draftPlan, input.observation);
  const promoteAllowed = canPromoteDraftPlan(input.draftPlan);

  if (input.dryRun) {
    return {
      action: "dry_run",
      confidence,
      promoteAllowed,
      reason: "Dry-run requested; observe and plan only."
    };
  }

  if (!promoteAllowed || confidence.reviewRequired) {
    return {
      action: "review_required",
      confidence,
      promoteAllowed,
      reason: "Draft requires review before execution or promotion."
    };
  }

  return {
    action: "execute",
    confidence,
    promoteAllowed,
    reason: "Draft is deterministic and promotable."
  };
}
