import { test } from "@playwright/test";
import { executePlanOnPage, type TestPlan } from "../../../tools/web-test-agent/runner";

const plan: TestPlan = {
  "id": "login-happy-path",
  "title": "Login happy path",
  "baseUrl": "https://example.com",
  "steps": [
    {
      "action": "goto",
      "value": "/login"
    },
    {
      "action": "fill",
      "target": "Email",
      "value": "user@example.com"
    },
    {
      "action": "fill",
      "target": "Password",
      "value": "change-me"
    },
    {
      "action": "click",
      "target": "Sign in"
    },
    {
      "action": "expectVisible",
      "target": "Dashboard"
    }
  ]
};

test(plan.title, async ({ page }) => {
  const steps = await executePlanOnPage(page, plan, {
    baseUrl: process.env.WEB_TEST_BASE_URL ?? plan.baseUrl,
    allowHealing: process.env.WEB_TEST_ALLOW_HEALING !== "false"
  });
  const failed = steps.find((step) => step.status === "failed");
  if (failed) {
    throw new Error(`Step ${failed.index} failed: ${failed.error}`);
  }
});
