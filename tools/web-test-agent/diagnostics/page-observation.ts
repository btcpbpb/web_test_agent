import path from "node:path";
import type { Page } from "@playwright/test";
import type { ObservationDirs, StepObservationRef } from "../types";
import { hashObject, relativeTo, writeJson } from "../shared/utils";

export async function collectPageSummary(page: Page): Promise<unknown> {
  return page.evaluate(() => ({
    url: location.href,
    title: document.title,
    headings: Array.from(document.querySelectorAll("h1,h2,h3")).slice(0, 20).map((element) => element.textContent?.trim()),
    interactive: Array.from(document.querySelectorAll("button,a,input,textarea,select,[role],[data-testid]"))
      .slice(0, 80)
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        text: (element.textContent || "").trim().slice(0, 120),
        role: element.getAttribute("role"),
        ariaLabel: element.getAttribute("aria-label"),
        testId: element.getAttribute("data-testid"),
        placeholder: element.getAttribute("placeholder"),
        name: element.getAttribute("name")
      }))
  }));
}

export async function collectPageFingerprint(page: Page): Promise<unknown> {
  const snapshot = await page.evaluate(`(() => {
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
    const normalizeText = (value) => (value || "").replace(/\\s+/g, " ").trim().slice(0, 120);
    return {
      url: location.href,
      pathname: location.pathname,
      title: document.title,
      headings: Array.from(document.querySelectorAll("h1,h2,h3")).slice(0, 30).map((element) => normalizeText(element.textContent)),
      interactive: Array.from(document.querySelectorAll(interactiveSelector)).slice(0, 120).map((element) => ({
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role") || "",
        text: normalizeText(element.innerText || element.textContent),
        ariaLabel: normalizeText(element.getAttribute("aria-label")),
        testId: element.getAttribute("data-testid") || "",
        placeholder: normalizeText(element.getAttribute("placeholder")),
        name: element.getAttribute("name") || "",
        href: element instanceof HTMLAnchorElement ? element.pathname : ""
      }))
    };
  })()`) as Record<string, unknown>;

  return {
    ...snapshot,
    hash: hashObject(snapshot),
    generatedAt: new Date().toISOString()
  };
}

export async function writeStepObservation(
  page: Page,
  dirs: ObservationDirs | undefined,
  rootDir: string,
  stepIndex: number,
  phase: "before" | "after"
): Promise<{ path: string; hash?: string } | undefined> {
  if (!dirs?.runDir && !dirs?.cacheDir) return undefined;
  const snapshot = await collectPageFingerprint(page) as { hash?: string };
  const fileName = `step-${String(stepIndex).padStart(3, "0")}-${phase}.json`;

  if (dirs.cacheDir) {
    await writeJson(path.join(dirs.cacheDir, fileName), snapshot).catch(() => undefined);
  }
  if (dirs.runDir) {
    const runPath = path.join(dirs.runDir, fileName);
    await writeJson(runPath, snapshot);
    return { path: relativeTo(rootDir, runPath), hash: snapshot.hash };
  }
  if (dirs.cacheDir) {
    const cachePath = path.join(dirs.cacheDir, fileName);
    return { path: relativeTo(rootDir, cachePath), hash: snapshot.hash };
  }
  return undefined;
}

export function hasObservation(observation: StepObservationRef): boolean {
  return Boolean(observation.before || observation.after || observation.beforeHash || observation.afterHash);
}
