import assert from "node:assert/strict";
import { test } from "node:test";
import { looksLikeSelector } from "../../tools/web-test-agent/locators/locator-resolver";

test("locator resolver recognizes css-like selectors", () => {
  assert.equal(looksLikeSelector("#login"), true);
  assert.equal(looksLikeSelector(".primary"), true);
  assert.equal(looksLikeSelector("[data-testid=\"submit\"]"), true);
  assert.equal(looksLikeSelector("button.primary"), true);
});

test("locator resolver treats plain text as semantic target", () => {
  assert.equal(looksLikeSelector("Sign in"), false);
  assert.equal(looksLikeSelector("登录"), false);
});
