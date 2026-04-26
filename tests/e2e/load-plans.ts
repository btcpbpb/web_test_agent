import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { listPlanFiles } from "../../tools/web-test-agent/plan-discovery";
import type { TestPlan } from "../../tools/web-test-agent/runner";

export function loadPlans(directory: string): TestPlan[] {
  const root = path.resolve(directory);
  return listPlanFiles(root)
    .sort((left, right) => left.localeCompare(right))
    .map((filePath) => JSON.parse(readFileSync(filePath, "utf8")) as TestPlan);
}

export function exists(directory: string): boolean {
  try {
    return statSync(directory).isDirectory();
  } catch {
    return false;
  }
}
