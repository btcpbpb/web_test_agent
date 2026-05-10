import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { readOption } from "./case-registry";
import { observePage } from "./agent/observation";
import { createDraftPlan } from "./agent/planner";
import { decideNextAction } from "./agent/decision";
import { runPlan } from "./runner";
import type { BrowserProfileName, Observation, TestPlan } from "./types";
import { parseBoolean, resolveUrl } from "./shared/utils";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const casePath = readOption(args, "--case");
  const planPath = readOption(args, "--plan");
  const dryRun = args.includes("--dry-run");
  const baseUrl = readOption(args, "--base-url") ?? process.env.WEB_TEST_BASE_URL;
  const observation = await collectObservation({ planPath, baseUrl, dryRun });
  const draftPlan = await createDraftPlan({ casePath, planPath, baseUrl, observation });
  const decision = decideNextAction({ draftPlan, observation, dryRun });

  if (dryRun || decision.action !== "execute" || !draftPlan.candidatePlan) {
    process.stdout.write(`${JSON.stringify({ decision, observation, draftPlan }, null, 2)}\n`);
    process.exitCode = decision.action === "review_required" && !dryRun ? 1 : 0;
    return;
  }

  const report = await runPlan(draftPlan.candidatePlan, {
    planPath,
    casePath,
    baseUrl,
    headed: parseBoolean(readOption(args, "--headed"), false),
    outputDir: path.resolve(readOption(args, "--output-dir") ?? "test-results/web-agent/runs"),
    updateCache: parseBoolean(readOption(args, "--update-cache"), true),
    storageState: readOption(args, "--storage-state"),
    preferCliReplay: parseBoolean(readOption(args, "--cli-replay"), true),
    project: readOption(args, "--project"),
    browserProfile: parseBrowserProfile(readOption(args, "--browser-profile"))
  });
  process.stdout.write(`${JSON.stringify({ decision, observation, report }, null, 2)}\n`);
  process.exitCode = report.status === "failed" ? 1 : 0;
}

async function collectObservation(input: { planPath?: string; baseUrl?: string; dryRun: boolean }): Promise<Observation | undefined> {
  const targetUrl = await resolveObservationUrl(input.planPath, input.baseUrl);
  if (!targetUrl) return undefined;

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
    return await observePage(page);
  } finally {
    await browser.close().catch(() => undefined);
  }
}

function parseBrowserProfile(value: string | undefined): BrowserProfileName | undefined {
  if (value === "chromium-desktop" || value === "firefox-desktop" || value === "webkit-desktop" || value === "chromium-mobile") {
    return value;
  }
  return undefined;
}

async function resolveObservationUrl(planPath?: string, baseUrl?: string): Promise<string | undefined> {
  if (!planPath) return baseUrl;
  const plan = JSON.parse(await readFile(path.resolve(planPath), "utf8")) as TestPlan;
  const goto = plan.steps.find((step) => step.action === "goto");
  if (goto?.value) return resolveUrl(goto.value, baseUrl ?? plan.baseUrl);
  return baseUrl ?? plan.baseUrl;
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
