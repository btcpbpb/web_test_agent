import type { Locator, Page } from "@playwright/test";
import type { LocatorHeal } from "../types";
import { cssEscape, similarity, tokenize } from "../shared/utils";

export interface ResolvedLocator {
  locator: Locator;
  healed?: LocatorHeal;
}

export async function resolveLocator(
  page: Page,
  target: string,
  timeout: number,
  allowHealing: boolean
): Promise<ResolvedLocator> {
  const preferred = buildPreferredCandidates(page, target);

  for (const candidate of preferred) {
    const locator = candidate.locator.first();
    if (await isUsable(locator, Math.min(timeout, 1500))) {
      return { locator, healed: candidate.healed };
    }
  }

  if (!allowHealing) {
    throw new Error(`locator-drift: no usable locator found for "${target}"`);
  }

  const domCandidates = await collectLocatorCandidates(page, target);
  for (const candidate of domCandidates) {
    const locator = candidate.locator.first();
    if (await isUsable(locator, Math.min(timeout, 1500))) {
      return {
        locator,
        healed: {
          original: target,
          replacement: candidate.replacement,
          strategy: candidate.strategy,
          score: candidate.score
        }
      };
    }
  }

  throw new Error(`locator-drift: no usable locator found for "${target}"`);
}

export function resolveLocatorCollection(page: Page, target: string): Locator {
  if (looksLikeSelector(target)) {
    return page.locator(target);
  }
  return page.getByText(target, { exact: false });
}

export function buildPreferredCandidates(page: Page, target: string): Array<{ locator: Locator; healed?: LocatorHeal }> {
  const candidates: Array<{ locator: Locator; healed?: LocatorHeal }> = [];

  if (looksLikeSelector(target)) {
    candidates.push({ locator: page.locator(target) });
  }

  candidates.push({ locator: page.getByTestId(target) });

  for (const role of ["button", "link", "textbox", "checkbox", "radio", "combobox", "tab", "menuitem", "option"] as const) {
    candidates.push({ locator: page.getByRole(role, { name: target, exact: false }) });
  }

  candidates.push({ locator: page.getByLabel(target, { exact: false }) });
  candidates.push({ locator: page.getByPlaceholder(target, { exact: false }) });
  candidates.push({ locator: page.getByText(target, { exact: false }) });

  return candidates;
}

export async function collectLocatorCandidates(
  page: Page,
  target: string
): Promise<Array<{ locator: Locator; replacement: string; strategy: string; score: number }>> {
  const targetTokens = tokenize(target);
  const elements = await page.evaluate(() => {
    const selector = [
      "button",
      "a",
      "input",
      "textarea",
      "select",
      "[role]",
      "[aria-label]",
      "[data-testid]",
      "[placeholder]",
      "label"
    ].join(",");

    return Array.from(document.querySelectorAll<HTMLElement>(selector)).slice(0, 300).map((element) => ({
      text: element.innerText || element.textContent || "",
      ariaLabel: element.getAttribute("aria-label") || "",
      placeholder: element.getAttribute("placeholder") || "",
      testId: element.getAttribute("data-testid") || "",
      id: element.id || "",
      name: element.getAttribute("name") || "",
      role: element.getAttribute("role") || element.tagName.toLowerCase(),
      tagName: element.tagName.toLowerCase()
    }));
  });

  return elements
    .map((element) => {
      const fields = [element.text, element.ariaLabel, element.placeholder, element.testId, element.id, element.name];
      const score = Math.max(...fields.map((field) => similarity(targetTokens, tokenize(field))));
      return { ...element, score };
    })
    .filter((element) => element.score >= 0.45)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .flatMap((element) => {
      if (element.testId) {
        return [{
          locator: page.getByTestId(element.testId),
          replacement: `data-testid=${element.testId}`,
          strategy: "semantic-dom-testid",
          score: element.score
        }];
      }
      if (element.ariaLabel) {
        return [{
          locator: page.getByLabel(element.ariaLabel, { exact: false }),
          replacement: `aria-label=${element.ariaLabel}`,
          strategy: "semantic-dom-aria-label",
          score: element.score
        }];
      }
      if (element.placeholder) {
        return [{
          locator: page.getByPlaceholder(element.placeholder, { exact: false }),
          replacement: `placeholder=${element.placeholder}`,
          strategy: "semantic-dom-placeholder",
          score: element.score
        }];
      }
      if (element.text.trim()) {
        return [{
          locator: page.getByText(element.text.trim(), { exact: false }),
          replacement: `text=${element.text.trim().slice(0, 80)}`,
          strategy: "semantic-dom-text",
          score: element.score
        }];
      }
      if (element.id) {
        return [{
          locator: page.locator(`#${cssEscape(element.id)}`),
          replacement: `#${element.id}`,
          strategy: "semantic-dom-id",
          score: element.score
        }];
      }
      return [];
    });
}

export async function isUsable(locator: Locator, timeout: number): Promise<boolean> {
  try {
    await locator.waitFor({ state: "visible", timeout });
    return (await locator.count()) > 0;
  } catch {
    return false;
  }
}

export function looksLikeSelector(target: string): boolean {
  return /^(css=|xpath=|\/{2}|\.|#|\[|[a-z][a-z0-9-]*(#|\.|\[|>))/i.test(target);
}
