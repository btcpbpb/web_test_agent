import type { FailureClass, RepairSuggestion, RunReport, StepReport } from "../types";

export interface FailureClassificationResult {
  failureClass: FailureClass;
  classification: RunReport["classification"];
  repairSuggestion?: RepairSuggestion;
}

export function classifyRunFailure(
  status: RunReport["status"],
  failedStep?: StepReport,
  topLevelError?: string
): FailureClassificationResult {
  if (status === "passed") {
    return { failureClass: "unknown", classification: "passed" };
  }
  if (status === "healed") {
    return {
      failureClass: "locator_drift",
      classification: "healed",
      repairSuggestion: failedStep ? createRepairSuggestion("locator_drift", failedStep) : undefined
    };
  }

  const failureClass = classifyFailure(failedStep, topLevelError);
  return {
    failureClass,
    classification: failureClass,
    repairSuggestion: failedStep ? createRepairSuggestion(failureClass, failedStep) : createTopLevelRepairSuggestion(failureClass)
  };
}

export function classifyFailure(failedStep?: StepReport, topLevelError?: string): FailureClass {
  const message = `${failedStep?.error ?? ""} ${topLevelError ?? ""}`.toLowerCase();
  const action = failedStep?.action ?? "";

  if (action.startsWith("expect") || message.includes("expect") || message.includes("mismatch")) {
    return "assertion_mismatch";
  }
  if (message.includes("locator-drift") || message.includes("strict mode violation") || message.includes("locator")) {
    return "locator_drift";
  }
  if (action === "goto" || action === "waitForURL" || message.includes("navigation") || message.includes("url")) {
    return "navigation_drift";
  }
  if (message.includes("net::") || message.includes("network") || message.includes("timeout") && action === "waitForResponse") {
    return "network_error";
  }
  if (message.includes("permission") || message.includes("forbidden") || message.includes("401") || message.includes("403")) {
    return "permission_blocked";
  }
  if (message.includes("not found") || message.includes("no data") || message.includes("empty") || message.includes("404")) {
    return "data_missing";
  }
  if (message.includes("semantic") || message.includes("flow changed")) {
    return "semantic_change";
  }
  if (message.includes("browser") || message.includes("context") || message.includes("executable")) {
    return "environment_error";
  }
  return "unknown";
}

export function createRepairSuggestion(failureClass: FailureClass, failedStep: StepReport): RepairSuggestion {
  switch (failureClass) {
    case "locator_drift":
      return {
        kind: "auto_heal_locator",
        summary: "Locator drift can be auto-healed when a high-confidence semantic replacement is found.",
        targetStep: failedStep.index,
        confidence: 0.75
      };
    case "navigation_drift":
      return {
        kind: "review_flow",
        summary: "Navigation changed. Review the route or preceding action before updating the formal case.",
        targetStep: failedStep.index,
        confidence: 0.7
      };
    case "assertion_mismatch":
    case "semantic_change":
      return {
        kind: "review_assertion",
        summary: "Assertion semantics changed. Generate a reviewed repair rather than auto-updating the formal case.",
        targetStep: failedStep.index,
        confidence: 0.7
      };
    case "data_missing":
      return {
        kind: "fix_data",
        summary: "Required test data is missing or no longer matches the case preconditions.",
        targetStep: failedStep.index,
        confidence: 0.65
      };
    case "permission_blocked":
      return {
        kind: "fix_environment",
        summary: "The browser session lacks required permission or authentication state.",
        targetStep: failedStep.index,
        confidence: 0.65
      };
    case "network_error":
    case "environment_error":
      return {
        kind: "fix_environment",
        summary: "Check network, browser project, base URL, and storage state before changing the case.",
        targetStep: failedStep.index,
        confidence: 0.6
      };
    case "unknown":
      return {
        kind: "manual_review",
        summary: "The failure does not match an automatic repair class. Inspect artifacts before changing the case.",
        targetStep: failedStep.index,
        confidence: 0.4
      };
  }
}

function createTopLevelRepairSuggestion(failureClass: FailureClass): RepairSuggestion {
  return {
    kind: failureClass === "environment_error" || failureClass === "network_error" ? "fix_environment" : "manual_review",
    summary: "Top-level runner failure occurred before a failed step could be isolated.",
    confidence: 0.4
  };
}
