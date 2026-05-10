import type { LocatorHeal, RepairSuggestion, StepReport } from "../types";

export function collectHealedLocators(steps: StepReport[]): LocatorHeal[] {
  return steps.flatMap((step) => (step.healed ? [step.healed] : []));
}

export function createLocatorHealingSuggestion(step: StepReport): RepairSuggestion | undefined {
  const healed = step.healed ?? step.healedLocator;
  if (!healed) return undefined;
  return {
    kind: "auto_heal_locator",
    summary: `Locator "${healed.original}" can be replaced with "${healed.replacement}" via ${healed.strategy}.`,
    targetStep: step.index,
    confidence: healed.score ?? 0.8
  };
}
