import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCliArgs, readPlanFromInput, runPlan } from "./execution/run-plan";
import { renderMarkdownReport } from "./reports/markdown-report";
import { errorMessage } from "./shared/utils";

export { executePlanOnPage } from "./execution/execute-plan";
export { runPlan, readPlanFromInput, parseCliArgs, parseMarkdownCase, normalizePlan } from "./execution/run-plan";
export { renderMarkdownReport } from "./reports/markdown-report";
export type {
  BrowserProfileName,
  CliOptions,
  DraftPlan,
  DraftStep,
  FailureClass,
  LocatorHeal,
  Observation,
  RepairSuggestion,
  RunReport,
  StepAction,
  StepReport,
  TestPlan,
  TestStep,
  UnresolvedIntent
} from "./types";

async function main(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(2));
  const plan = await readPlanFromInput(options);
  const report = await runPlan(plan, options);
  process.stdout.write(`${renderMarkdownReport(report)}\n`);
  process.exitCode = report.status === "failed" ? 1 : 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error) => {
    process.stderr.write(`${errorMessage(error)}\n`);
    process.exitCode = 1;
  });
}
