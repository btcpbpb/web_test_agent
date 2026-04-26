import { expect, test } from "@playwright/test";

const baseUrl = process.env.WEB_TEST_BASE_URL || "https://www.saucedemo.com";

function resolveUrl(value: string): string {
  if (/^https?:\/\//i.test(value)) return value;
  if (!baseUrl) return value;
  return new URL(value, baseUrl).toString();
}

test("SauceDemo checkout flow", async ({ page }) => {
  // Step 1: goto
  await page.goto(resolveUrl("/"), { waitUntil: "domcontentloaded", timeout: 30000 });
  // Step 2: fill
  await page.locator("[data-test=\"username\"]").fill("standard_user", { timeout: 30000 });
  // Step 3: fill
  await page.locator("[data-test=\"password\"]").fill("secret_sauce", { timeout: 30000 });
  // Step 4: click
  await page.locator("[data-test=\"login-button\"]").click({ timeout: 30000 });
  // Step 5: expectVisible
  await expect(page.getByText("Products", { exact: false }).first()).toBeVisible({ timeout: 30000 });
  // Step 6: click
  await page.locator("[data-test=\"add-to-cart-sauce-labs-backpack\"]").click({ timeout: 30000 });
  // Step 7: click
  await page.locator("[data-test=\"add-to-cart-sauce-labs-bike-light\"]").click({ timeout: 30000 });
  // Step 8: click
  await page.locator("[data-test=\"shopping-cart-link\"]").click({ timeout: 30000 });
  // Step 9: expectVisible
  await expect(page.getByText("Sauce Labs Backpack", { exact: false }).first()).toBeVisible({ timeout: 30000 });
  // Step 10: expectVisible
  await expect(page.getByText("Sauce Labs Bike Light", { exact: false }).first()).toBeVisible({ timeout: 30000 });
  // Step 11: click
  await page.locator("[data-test=\"checkout\"]").click({ timeout: 30000 });
  // Step 12: fill
  await page.locator("[data-test=\"firstName\"]").fill("Ada", { timeout: 30000 });
  // Step 13: fill
  await page.locator("[data-test=\"lastName\"]").fill("Lovelace", { timeout: 30000 });
  // Step 14: fill
  await page.locator("[data-test=\"postalCode\"]").fill("12345", { timeout: 30000 });
  // Step 15: click
  await page.locator("[data-test=\"continue\"]").click({ timeout: 30000 });
  // Step 16: expectVisible
  await expect(page.getByText("Checkout: Overview", { exact: false }).first()).toBeVisible({ timeout: 30000 });
  // Step 17: click
  await page.locator("[data-test=\"finish\"]").click({ timeout: 30000 });
  // Step 18: expectVisible
  await expect(page.getByText("Thank you for your order!", { exact: false }).first()).toBeVisible({ timeout: 30000 });
});
