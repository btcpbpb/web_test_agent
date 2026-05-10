import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyFailure, classifyRunFailure } from "../../tools/web-test-agent/classification/failure-classifier";
import type { StepReport } from "../../tools/web-test-agent/types";

test("classifies locator drift", () => {
  const step = failedStep("click", "locator-drift: no usable locator found");

  assert.equal(classifyFailure(step), "locator_drift");
});

test("classifies assertion mismatch", () => {
  const step = failedStep("expectVisible", "expect(locator).toBeVisible failed");

  assert.equal(classifyFailure(step), "assertion_mismatch");
});

test("run failure includes repair suggestion", () => {
  const step = failedStep("goto", "navigation timeout");
  const result = classifyRunFailure("failed", step);

  assert.equal(result.failureClass, "navigation_drift");
  assert.equal(result.repairSuggestion?.kind, "review_flow");
});

function failedStep(action: StepReport["action"], error: string): StepReport {
  return {
    index: 1,
    action,
    status: "failed",
    durationMs: 10,
    error
  };
}
