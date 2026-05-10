import assert from "node:assert/strict";
import { test } from "node:test";
import { compileDraftPlan, canPromoteDraftPlan, parseRuleStep, promoteDraftPlan } from "../../tools/web-test-agent/compiler";

test("rule parser maps recognized steps to candidate TestStep", () => {
  const parsed = parseRuleStep("点击 登录", 1);

  assert.deepEqual(parsed.draftStep.candidate, { action: "click", target: "登录" });
  assert.equal(parsed.draftStep.reviewRequired, false);
  assert.equal(parsed.unresolved, undefined);
});

test("draft plan keeps unresolved intents instead of failing", () => {
  const draft = compileDraftPlan("# Login\n- goto /login\n- solve captcha magically", {
    owner: "qa",
    priority: "P2",
    stability: "experimental",
    tags: ["draft"],
    environments: ["local"]
  });

  assert.equal(draft.candidatePlan?.steps.length, 1);
  assert.equal(draft.unresolvedIntents.length, 1);
  assert.equal(draft.reviewRequired, true);
  assert.equal(canPromoteDraftPlan(draft), false);
});

test("promote returns formal plan only for fully reviewed draft", () => {
  const draft = compileDraftPlan("# Smoke\n- goto /", {
    owner: "qa",
    priority: "P2",
    stability: "experimental",
    tags: ["draft"],
    environments: ["local"]
  });

  assert.equal(canPromoteDraftPlan(draft), true);
  assert.equal(promoteDraftPlan(draft).steps[0]?.action, "goto");
});
