import { test } from "@playwright/test";
import { executePlanOnPage } from "../../tools/web-test-agent/runner";
import { exists, loadPlans } from "./load-plans";

const casesDir = process.env.WEB_TEST_CASES_DIR || "tests/e2e/cases";
const plans = exists(casesDir) ? loadPlans(casesDir) : [];

test.describe("web-agent suite", () => {
  if (plans.length === 0) {
    test.skip("no plan files found", async () => {
      // Keeps Playwright happy when the suite directory has not been populated yet.
    });
  }

  for (const plan of plans) {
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
  }
});
