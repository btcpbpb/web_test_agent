import type { RunReport } from "../types";

export function renderMarkdownReport(report: RunReport): string {
  const lines = [
    `# ${report.title}`,
    "",
    `Status: ${report.status}`,
    `Classification: ${report.classification}`,
    `Failure class: ${report.failureClass}`,
    `Engine: ${report.engine}`,
    `Started: ${report.startedAt}`,
    `Duration: ${report.durationMs}ms`,
    `Cache: ${report.cache.hit ? "hit" : "miss"} (${report.cache.key})`,
    report.cliReplay
      ? `CLI replay: ${report.cliReplay.passed ? "passed" : "failed"} (${report.cliReplay.durationMs}ms)`
      : "CLI replay: skipped",
    ""
  ];

  if (report.repairSuggestion) {
    lines.push(`Repair suggestion: ${report.repairSuggestion.summary}`, "");
  }

  if (report.error) {
    lines.push(`Error: ${report.error}`, "");
  }

  lines.push("## Steps", "");
  for (const step of report.steps) {
    const target = step.target ? ` target="${step.target}"` : "";
    const healed = step.healed ? ` healed="${step.healed.replacement}"` : "";
    const failure = step.failureClass ? ` failureClass="${step.failureClass}"` : "";
    const repair = step.repairSuggestion ? ` repairSuggestion="${step.repairSuggestion.summary.replace(/\r?\n/g, " ").slice(0, 160)}"` : "";
    const error = step.error ? ` error="${step.error.replace(/\r?\n/g, " ").slice(0, 180)}"` : "";
    lines.push(`- ${step.index}. ${step.status} ${step.action}${target}${healed}${failure}${repair}${error}`);
  }

  if (report.healing.length > 0) {
    lines.push("", "## Healing", "");
    for (const heal of report.healing) {
      lines.push(`- ${heal.original} -> ${heal.replacement} via ${heal.strategy}`);
    }
  }

  lines.push("", "## Artifacts", "");
  lines.push(`- JSON: ${report.artifacts.reportJson}`);
  lines.push(`- Replay spec: ${report.artifacts.replaySpec}`);
  lines.push(`- Plan snapshot: ${report.artifacts.planSnapshot}`);
  if (report.artifacts.trace) lines.push(`- Trace: ${report.artifacts.trace}`);
  if (report.artifacts.screenshot) lines.push(`- Screenshot: ${report.artifacts.screenshot}`);
  if (report.artifacts.pageSummary) lines.push(`- Page summary: ${report.artifacts.pageSummary}`);
  if (report.artifacts.pageFingerprint) lines.push(`- Page fingerprint: ${report.artifacts.pageFingerprint}`);
  if (report.artifacts.stepObservations) lines.push(`- Step observations: ${report.artifacts.stepObservations}`);
  if (report.artifacts.healingSuggestions) lines.push(`- Healing suggestions: ${report.artifacts.healingSuggestions}`);

  return `${lines.join("\n")}\n`;
}
