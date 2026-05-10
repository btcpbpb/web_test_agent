import type { Page } from "@playwright/test";
import type { Observation } from "../types";
import { hashObject } from "../shared/utils";

export async function observePage(page: Page): Promise<Observation> {
  const snapshot = await page.evaluate(`(() => {
    const normalizeText = (value) => (value || "").replace(/\s+/g, " ").trim();
    const interactiveSelector = [
      "a[href]",
      "button",
      "input",
      "textarea",
      "select",
      "[role]",
      "[data-testid]",
      "[aria-label]",
      "[placeholder]"
    ].join(",");

    return {
      url: location.href,
      title: document.title,
      headings: Array.from(document.querySelectorAll("h1,h2,h3")).slice(0, 30).map((element) => normalizeText(element.textContent)),
      visibleText: Array.from(document.body.querySelectorAll("body, main, section, article, p, li, label, button, a"))
        .filter((element) => element.offsetParent !== null || element === document.body)
        .slice(0, 80)
        .map((element) => normalizeText(element.innerText || element.textContent).slice(0, 180))
        .filter(Boolean),
      interactiveElements: Array.from(document.querySelectorAll(interactiveSelector)).slice(0, 120).map((element) => ({
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role") || undefined,
        text: normalizeText(element.innerText || element.textContent).slice(0, 120) || undefined,
        ariaLabel: normalizeText(element.getAttribute("aria-label")) || undefined,
        testId: element.getAttribute("data-testid") || undefined,
        placeholder: normalizeText(element.getAttribute("placeholder")) || undefined,
        name: element.getAttribute("name") || undefined,
        href: element instanceof HTMLAnchorElement ? element.href : undefined
      }))
    };
  })()`) as Omit<Observation, "fingerprint" | "generatedAt">;

  return {
    ...snapshot,
    fingerprint: hashObject(snapshot),
    generatedAt: new Date().toISOString()
  };
}
