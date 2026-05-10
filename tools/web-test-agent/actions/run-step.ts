import { expect, type Page } from "@playwright/test";
import path from "node:path";
import type { LocatorHeal, TestStep } from "../types";
import { errorMessage, escapeRegExp, resolveUrl } from "../shared/utils";
import { resolveLocator, resolveLocatorCollection } from "../locators/locator-resolver";

export const defaultStepTimeout = 30_000;

export async function runStep(page: Page, step: TestStep, baseUrl: string | undefined, allowHealing: boolean): Promise<LocatorHeal | undefined> {
  const timeout = step.timeout ?? defaultStepTimeout;

  switch (step.action) {
    case "goto": {
      const url = resolveUrl(requiredValue(step), baseUrl);
      await page.goto(url, { waitUntil: "domcontentloaded", timeout });
      return undefined;
    }
    case "click": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.click({ timeout });
      return resolved.healed;
    }
    case "doubleClick": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.dblclick({ timeout });
      return resolved.healed;
    }
    case "rightClick": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.click({ button: "right", timeout });
      return resolved.healed;
    }
    case "fill": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.fill(requiredValue(step), { timeout });
      return resolved.healed;
    }
    case "clear": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.clear({ timeout });
      return resolved.healed;
    }
    case "press": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.press(requiredValue(step), { timeout });
      return resolved.healed;
    }
    case "keyboardShortcut": {
      await page.keyboard.press(requiredValue(step));
      return undefined;
    }
    case "focus": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.focus({ timeout });
      return resolved.healed;
    }
    case "blur": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.blur({ timeout });
      return resolved.healed;
    }
    case "hover": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.hover({ timeout });
      return resolved.healed;
    }
    case "dragAndDrop": {
      const source = await resolveLocator(page, requiredSource(step), timeout, allowHealing);
      const target = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await source.locator.dragTo(target.locator, { timeout });
      return source.healed ?? target.healed;
    }
    case "selectOption": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.selectOption(requiredValue(step), { timeout });
      return resolved.healed;
    }
    case "check":
    case "setRadio": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.check({ timeout });
      return resolved.healed;
    }
    case "uncheck": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.uncheck({ timeout });
      return resolved.healed;
    }
    case "uploadFile": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.setInputFiles(resolveFiles(step), { timeout });
      return resolved.healed;
    }
    case "wait": {
      await page.waitForTimeout(Number(step.value ?? step.timeout ?? 1000));
      return undefined;
    }
    case "waitForLink": {
      await page.waitForFunction(
        (selector) => Array.from(document.querySelectorAll<HTMLAnchorElement>(selector))
          .some((link) => link.href && link.offsetParent !== null),
        requiredTarget(step),
        { timeout, polling: 250 }
      );
      return undefined;
    }
    case "waitForURL": {
      await page.waitForURL(resolveUrl(requiredValue(step), baseUrl), { timeout });
      return undefined;
    }
    case "waitForResponse":
    case "expectResponse": {
      await page.waitForResponse(
        (response) => responseMatches(response.url(), step) && (!step.status || response.status() === step.status),
        { timeout }
      );
      return undefined;
    }
    case "openFirstLink": {
      const selectedHref = await pickLinkHref(page, requiredTarget(step), "first", timeout);
      await page.goto(selectedHref, { waitUntil: "domcontentloaded", timeout });
      return undefined;
    }
    case "openRandomLink": {
      const selectedHref = await pickLinkHref(page, requiredTarget(step), "random", timeout);
      await page.goto(selectedHref, { waitUntil: "domcontentloaded", timeout });
      return undefined;
    }
    case "scrollTo": {
      await scrollTo(page, step);
      return undefined;
    }
    case "scrollIntoView": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.scrollIntoViewIfNeeded({ timeout });
      return resolved.healed;
    }
    case "scrollUntilVisible": {
      await scrollUntilVisible(page, requiredTarget(step), timeout);
      return undefined;
    }
    case "mockRoute": {
      await page.route(requiredTarget(step), async (route) => {
        await route.fulfill({
          status: step.status ?? 200,
          contentType: step.attribute ?? "application/json",
          body: step.value ?? "{}"
        });
      });
      return undefined;
    }
    case "setViewport": {
      await page.setViewportSize(parseSize(step));
      return undefined;
    }
    case "setGeolocation": {
      await page.context().setGeolocation({
        latitude: requiredNumber(step.latitude, "latitude"),
        longitude: requiredNumber(step.longitude, "longitude")
      });
      return undefined;
    }
    case "setPermissions": {
      await page.context().grantPermissions((step.permissions ?? splitCsv(requiredValue(step))) as Parameters<ReturnType<Page["context"]>["grantPermissions"]>[0]);
      return undefined;
    }
    case "saveStorageState": {
      await page.context().storageState({ path: step.path ?? requiredValue(step) });
      return undefined;
    }
    case "expectVisible": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await expect(resolved.locator).toBeVisible({ timeout });
      return resolved.healed;
    }
    case "expectHidden": {
      await expect(resolveLocatorCollection(page, requiredTarget(step)).first()).toBeHidden({ timeout });
      return undefined;
    }
    case "expectText": {
      if (step.target && step.value) {
        const resolved = await resolveLocator(page, step.target, timeout, allowHealing);
        await expect(resolved.locator).toContainText(step.value, { timeout });
        return resolved.healed;
      }

      const text = step.value ?? requiredTarget(step);
      await expect(page.getByText(text, { exact: false }).first()).toBeVisible({ timeout });
      return undefined;
    }
    case "expectURL": {
      await expect(page).toHaveURL(new RegExp(escapeRegExp(requiredValue(step))), { timeout });
      return undefined;
    }
    case "expectEnabled": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await expect(resolved.locator).toBeEnabled({ timeout });
      return resolved.healed;
    }
    case "expectDisabled": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await expect(resolved.locator).toBeDisabled({ timeout });
      return resolved.healed;
    }
    case "expectValue": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await expect(resolved.locator).toHaveValue(requiredValue(step), { timeout });
      return resolved.healed;
    }
    case "expectCount": {
      await expect(resolveLocatorCollection(page, requiredTarget(step))).toHaveCount(requiredCount(step), { timeout });
      return undefined;
    }
    case "expectAttribute": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await expect(resolved.locator).toHaveAttribute(requiredAttribute(step), requiredValue(step), { timeout });
      return resolved.healed;
    }
    case "expectTitle": {
      await expect(page).toHaveTitle(new RegExp(escapeRegExp(requiredValue(step))), { timeout });
      return undefined;
    }
    case "expectDownload": {
      const downloadPromise = page.waitForEvent("download", { timeout });
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.click({ timeout });
      const download = await downloadPromise;
      if (step.path) {
        await download.saveAs(step.path);
      }
      return resolved.healed;
    }
    case "expectNewPage": {
      const pagePromise = page.context().waitForEvent("page", { timeout });
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await resolved.locator.click({ timeout });
      const newPage = await pagePromise;
      await newPage.waitForLoadState("domcontentloaded", { timeout }).catch(() => undefined);
      if (step.value) {
        await expect(newPage).toHaveURL(new RegExp(escapeRegExp(step.value)), { timeout });
      }
      return resolved.healed;
    }
    case "expectScreenshot": {
      if (step.path) {
        await expect(page).toHaveScreenshot(path.basename(step.path), { timeout });
      } else {
        await expect(page).toHaveScreenshot({ timeout });
      }
      return undefined;
    }
    case "expectToast": {
      const resolved = await resolveLocator(page, requiredTarget(step), timeout, allowHealing);
      await expect(resolved.locator).toBeVisible({ timeout });
      return resolved.healed;
    }
    case "expectVideoPlaying": {
      await expectVideoPlaying(page, timeout);
      return undefined;
    }
    case "expectDialog":
    case "acceptDialog":
    case "dismissDialog": {
      const dialogPromise = page.waitForEvent("dialog", { timeout });
      if (step.target) {
        const resolved = await resolveLocator(page, step.target, timeout, allowHealing);
        await resolved.locator.click({ timeout });
      }
      const dialog = await dialogPromise;
      if (step.value && !dialog.message().includes(step.value)) {
        throw new Error(`dialog message mismatch: expected "${step.value}", got "${dialog.message()}"`);
      }
      if (step.action === "acceptDialog") {
        await dialog.accept(step.expected);
      } else {
        await dialog.dismiss();
      }
      return undefined;
    }
    case "frameClick": {
      const frame = page.frameLocator(requiredSource(step));
      await frame.locator(requiredTarget(step)).click({ timeout });
      return undefined;
    }
    case "frameFill": {
      const frame = page.frameLocator(requiredSource(step));
      await frame.locator(requiredTarget(step)).fill(requiredValue(step), { timeout });
      return undefined;
    }
    case "frameExpectVisible": {
      const frame = page.frameLocator(requiredSource(step));
      await expect(frame.locator(requiredTarget(step))).toBeVisible({ timeout });
      return undefined;
    }
    default:
      throw new Error(`Unsupported action: ${(step as TestStep).action}`);
  }
}

async function expectVideoPlaying(page: Page, timeout: number): Promise<void> {
  await page.waitForSelector("video", { state: "attached", timeout });
  await page.locator("video").first().scrollIntoViewIfNeeded().catch(() => undefined);
  await page.locator("video").first().click({ timeout: Math.min(timeout, 5000) }).catch(() => undefined);
  await page.keyboard.press("Space").catch(() => undefined);

  try {
    await page.waitForFunction(
      () => {
        const video = document.querySelector("video");
        if (!video) return false;

        video.muted = true;
        try {
          void video.play();
        } catch {
          // Browser autoplay policy may still require the earlier click/keyboard attempts.
        }

        const now = performance.now();
        const previous = (video as HTMLVideoElement & { __webTestVideoProbe?: { time: number; observedAt: number } }).__webTestVideoProbe;
        const progressed = previous ? video.currentTime > previous.time + 0.2 : false;
        (video as HTMLVideoElement & { __webTestVideoProbe?: { time: number; observedAt: number } }).__webTestVideoProbe = {
          time: video.currentTime,
          observedAt: now
        };
        return progressed && !video.paused && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
      },
      undefined,
      { timeout, polling: 250 }
    );
  } catch (error) {
    const reason = await page.evaluate(() => {
      const video = document.querySelector("video");
      if (!video) return "video element not found";
      return `paused=${video.paused}, readyState=${video.readyState}, currentTime=${video.currentTime}`;
    }).catch(() => errorMessage(error));
    throw new Error(`video-not-playing: ${reason}`);
  }
}

async function pickLinkHref(page: Page, selector: string, mode: "first" | "random", timeout: number): Promise<string> {
  await page.waitForFunction(
    (linkSelector) => Array.from(document.querySelectorAll<HTMLAnchorElement>(linkSelector))
      .some((link) => link.href && link.offsetParent !== null),
    selector,
    { timeout, polling: 250 }
  );

  return page.evaluate(({ linkSelector, pickMode }) => {
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(linkSelector))
      .map((link) => link.href)
      .filter((href) => href && href.startsWith("http"));
    if (links.length === 0) {
      throw new Error(`No links found for selector: ${linkSelector}`);
    }
    return pickMode === "first" ? links[0] : links[Math.floor(Math.random() * links.length)];
  }, { linkSelector: selector, pickMode: mode });
}

function requiredTarget(step: TestStep): string {
  if (!step.target) throw new Error(`${step.action} requires target`);
  return step.target;
}

function requiredSource(step: TestStep): string {
  if (!step.source) throw new Error(`${step.action} requires source`);
  return step.source;
}

function requiredValue(step: TestStep): string {
  if (!step.value) throw new Error(`${step.action} requires value`);
  return step.value;
}

function requiredAttribute(step: TestStep): string {
  if (!step.attribute) throw new Error(`${step.action} requires attribute`);
  return step.attribute;
}

function requiredCount(step: TestStep): number {
  if (typeof step.count === "number") return step.count;
  if (step.value && Number.isFinite(Number(step.value))) return Number(step.value);
  throw new Error(`${step.action} requires count or numeric value`);
}

function requiredNumber(value: number | undefined, field: string): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error(`${field} is required`);
}

function resolveFiles(step: TestStep): string | string[] {
  const files = step.files ?? (step.path ? [step.path] : step.value ? [step.value] : []);
  if (files.length === 0) throw new Error(`${step.action} requires files, path, or value`);
  return files.length === 1 ? files[0] : files;
}

function parseSize(step: TestStep): { width: number; height: number } {
  if (step.width && step.height) return { width: step.width, height: step.height };
  const value = requiredValue(step).match(/^(\d+)x(\d+)$/i);
  if (!value) throw new Error(`${step.action} requires width/height or value like 1280x720`);
  return { width: Number(value[1]), height: Number(value[2]) };
}

function splitCsv(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function responseMatches(url: string, step: TestStep): boolean {
  const expected = step.url ?? step.target ?? step.value;
  if (!expected) return true;
  return url.includes(expected);
}

async function scrollTo(page: Page, step: TestStep): Promise<void> {
  const value = step.value?.toLowerCase();
  if (value === "top") {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    return;
  }
  if (value === "bottom") {
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    return;
  }
  await page.evaluate(({ x, y }) => window.scrollTo({ left: x ?? 0, top: y ?? 0, behavior: "instant" }), {
    x: step.x,
    y: step.y ?? Number(step.value ?? 0)
  });
}

async function scrollUntilVisible(page: Page, target: string, timeout: number): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const visible = await page.getByText(target, { exact: false }).first().isVisible().catch(() => false);
    if (visible) return;
    await page.mouse.wheel(0, 800);
    await page.waitForTimeout(100);
  }
  throw new Error(`scrollUntilVisible timeout for "${target}"`);
}
