import { readFileSync } from "node:fs";
import { test } from "@playwright/test";
import { executePlanOnPage, type TestPlan } from "../../tools/web-test-agent/runner";

const planFile = process.env.WEB_TEST_PLAN_FILE;

test.skip(!planFile, "WEB_TEST_PLAN_FILE is required for web-agent replay.");

const plan = planFile
  ? JSON.parse(readFileSync(planFile, "utf8")) as TestPlan
  : { id: "web-agent-replay-placeholder", title: "web-agent replay placeholder", steps: [] };

test(plan.title, async ({ page }) => {
  const steps = await executePlanOnPage(page, plan, {
    baseUrl: process.env.WEB_TEST_BASE_URL || plan.baseUrl,
    allowHealing: process.env.WEB_TEST_ALLOW_HEALING !== "false"
  });

  const failed = steps.find((step) => step.status === "failed");
  if (failed) {
    throw new Error(`Step ${failed.index} failed: ${failed.error}`);
  }
});
