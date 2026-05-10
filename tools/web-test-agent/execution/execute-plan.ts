import type { Page } from "@playwright/test";
import { runStep } from "../actions/run-step";
import { classifyFailure, createRepairSuggestion } from "../classification/failure-classifier";
import { hasObservation, writeStepObservation } from "../diagnostics/page-observation";
import type { ObservationDirs, StepObservationRef, StepReport, TestPlan } from "../types";
import { errorMessage, maskSecret } from "../shared/utils";

export async function executePlanOnPage(
  page: Page,
  plan: TestPlan,
  options: { baseUrl?: string; stopOnFailure?: boolean; allowHealing?: boolean; observationDirs?: ObservationDirs; rootDir?: string } = {}
): Promise<StepReport[]> {
  const reports: StepReport[] = [];
  const rootDir = options.rootDir ?? process.cwd();

  for (const [index, step] of plan.steps.entries()) {
    const started = Date.now();
    const stepNumber = index + 1;
    const observation: StepObservationRef = {};
    const before = await writeStepObservation(page, options.observationDirs, rootDir, stepNumber, "before").catch(() => undefined);
    if (before) {
      observation.before = before.path;
      observation.beforeHash = before.hash;
    }

    try {
      const healed = await runStep(page, step, options.baseUrl ?? plan.baseUrl, options.allowHealing !== false);
      const after = await writeStepObservation(page, options.observationDirs, rootDir, stepNumber, "after").catch(() => undefined);
      if (after) {
        observation.after = after.path;
        observation.afterHash = after.hash;
      }
      reports.push({
        index: stepNumber,
        action: step.action,
        target: step.target,
        value: maskSecret(step.value, step.target),
        status: "passed",
        durationMs: Date.now() - started,
        healed,
        healedLocator: healed,
        observation: hasObservation(observation) ? observation : undefined
      });
    } catch (error) {
      const after = await writeStepObservation(page, options.observationDirs, rootDir, stepNumber, "after").catch(() => undefined);
      if (after) {
        observation.after = after.path;
        observation.afterHash = after.hash;
      }
      const partial: StepReport = {
        index: stepNumber,
        action: step.action,
        target: step.target,
        value: maskSecret(step.value, step.target),
        status: "failed",
        durationMs: Date.now() - started,
        error: errorMessage(error),
        observation: hasObservation(observation) ? observation : undefined
      };
      partial.failureClass = classifyFailure(partial);
      partial.repairSuggestion = createRepairSuggestion(partial.failureClass, partial);
      reports.push(partial);

      if (options.stopOnFailure !== false) {
        break;
      }
    }
  }

  return reports;
}
