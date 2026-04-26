import { expect, test, type Page } from "@playwright/test";

const baseUrl = process.env.WEB_TEST_BASE_URL || "https://www.bilibili.com";

function resolveUrl(value: string): string {
  if (/^https?:\/\//i.test(value)) return value;
  if (!baseUrl) return value;
  return new URL(value, baseUrl).toString();
}

async function pickRandomHref(page: Page, selector: string): Promise<string> {
  return page.evaluate((linkSelector) => {
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(linkSelector))
      .map((link) => link.href)
      .filter((href) => href && href.startsWith("http"));
    if (links.length === 0) {
      throw new Error(`No links found for selector: ${linkSelector}`);
    }
    return links[Math.floor(Math.random() * links.length)];
  }, selector);
}

async function expectVideoPlaying(page: Page, timeout: number): Promise<void> {
  await page.waitForSelector("video", { state: "attached", timeout });
  await page.locator("video").first().scrollIntoViewIfNeeded().catch(() => undefined);
  await page.locator("video").first().click({ timeout: Math.min(timeout, 5000) }).catch(() => undefined);
  await page.keyboard.press("Space").catch(() => undefined);
  const result = await page.waitForFunction(
    async () => {
      const video = document.querySelector("video");
      if (!video) return { ok: false, reason: "video element not found" };
      video.muted = true;
      try {
        await video.play();
      } catch {
      }
      const start = video.currentTime;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const progressed = video.currentTime > start + 0.2;
      return {
        ok: progressed && !video.paused && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA,
        reason: `paused=${video.paused}, readyState=${video.readyState}, start=${start}, end=${video.currentTime}`
      };
    },
    undefined,
    { timeout, polling: 1000 }
  );
  const value = await result.jsonValue() as { ok: boolean; reason: string };
  if (!value.ok) {
    throw new Error(`video-not-playing: ${value.reason}`);
  }
}

test("Bilibili random popular video playback", async ({ page }) => {
  // Step 1: goto
  await page.goto(resolveUrl("/"), { waitUntil: "domcontentloaded", timeout: 60000 });
  // Step 2: goto
  await page.goto(resolveUrl("/v/popular/all"), { waitUntil: "domcontentloaded", timeout: 60000 });
  // Step 3: expectVisible
  await expect(page.getByText("热门", { exact: false }).first()).toBeVisible({ timeout: 30000 });
  // Step 4: openRandomLink
  await page.goto(await pickRandomHref(page, "a[href*=\"/video/\"]"), { waitUntil: "domcontentloaded", timeout: 60000 });
  // Step 5: expectURL
  await expect(page).toHaveURL(new RegExp("/video/"), { timeout: 30000 });
  // Step 6: expectVideoPlaying
  await expectVideoPlaying(page, 60000);
});
