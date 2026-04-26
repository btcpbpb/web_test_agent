import { chromium, expect, type BrowserContextOptions, type Locator, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createCacheIdentity, stableStringify, type CacheIdentity } from "./cache-key";
import { WebTestCache } from "./cache-db";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

export type StepAction =
  | "goto"
  | "click"
  | "doubleClick"
  | "rightClick"
  | "fill"
  | "clear"
  | "press"
  | "keyboardShortcut"
  | "focus"
  | "blur"
  | "hover"
  | "dragAndDrop"
  | "selectOption"
  | "check"
  | "uncheck"
  | "setRadio"
  | "uploadFile"
  | "wait"
  | "waitForLink"
  | "waitForURL"
  | "waitForResponse"
  | "expectResponse"
  | "openFirstLink"
  | "openRandomLink"
  | "scrollTo"
  | "scrollIntoView"
  | "scrollUntilVisible"
  | "expectHidden"
  | "expectVisible"
  | "expectText"
  | "expectURL"
  | "expectVideoPlaying"
  | "expectEnabled"
  | "expectDisabled"
  | "expectValue"
  | "expectCount"
  | "expectAttribute"
  | "expectTitle"
  | "expectDownload"
  | "expectNewPage"
  | "expectScreenshot"
  | "expectToast"
  | "expectDialog"
  | "acceptDialog"
  | "dismissDialog"
  | "frameClick"
  | "frameFill"
  | "frameExpectVisible"
  | "mockRoute"
  | "setViewport"
  | "setGeolocation"
  | "setPermissions"
  | "saveStorageState";

export interface TestStep {
  action: StepAction;
  target?: string;
  source?: string;
  value?: string;
  expected?: string;
  attribute?: string;
  path?: string;
  url?: string;
  method?: string;
  status?: number;
  count?: number;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  latitude?: number;
  longitude?: number;
  files?: string[];
  permissions?: string[];
  timeout?: number;
  note?: string;
}

export interface TestPlan {
  id: string;
  title: string;
  baseUrl?: string;
  tags?: string[];
  owner?: string;
  priority?: "P0" | "P1" | "P2" | "P3";
  stability?: "stable" | "quarantined" | "experimental";
  environments?: string[];
  dataRequirements?: string[];
  createdFrom?: {
    type: "natural-language" | "manual" | "imported";
    source?: string;
    createdAt?: string;
  };
  steps: TestStep[];
  metadata?: Record<string, unknown>;
}

export interface CliOptions {
  planPath?: string;
  casePath?: string;
  baseUrl?: string;
  headed: boolean;
  outputDir: string;
  updateCache: boolean;
  storageState?: string;
}

interface LocatorHeal {
  original: string;
  replacement: string;
  strategy: string;
  score?: number;
}

interface StepReport {
  index: number;
  action: StepAction;
  target?: string;
  value?: string;
  status: "passed" | "failed";
  durationMs: number;
  error?: string;
  healed?: LocatorHeal;
}

export interface RunReport {
  id: string;
  title: string;
  status: "passed" | "failed" | "healed";
  classification: "passed" | "healed" | "locator-drift" | "assertion-failed" | "environment-failed";
  startedAt: string;
  durationMs: number;
  engine: "playwright-cli" | "programmatic";
  baseUrl?: string;
  cache: {
    key: string;
    hit: boolean;
    specPath: string;
    planHash: string;
    appVersion: string;
    environment: string;
    runnerVersion: string;
    playwrightVersion: string;
  };
  cliReplay?: {
    attempted: boolean;
    passed: boolean;
    durationMs: number;
    stdout?: string;
    stderr?: string;
    error?: string;
  };
  artifacts: {
    outputDir: string;
    reportJson: string;
    reportMd: string;
    trace?: string;
    screenshot?: string;
    pageSummary?: string;
    pageFingerprint?: string;
    healingSuggestions?: string;
    replaySpec: string;
    planSnapshot: string;
  };
  steps: StepReport[];
  healing: LocatorHeal[];
  error?: string;
}

interface CliReplayResult {
  passed: boolean;
  durationMs: number;
  stdoutPath: string;
  stderrPath: string;
  error?: string;
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const replaySpecPath = path.join(rootDir, "tests/e2e/web-agent.replay.spec.ts");
const defaultOutputDir = path.join(rootDir, "test-results/web-agent/runs");
const defaultStepTimeout = 30_000;

export async function executePlanOnPage(
  page: Page,
  plan: TestPlan,
  options: { baseUrl?: string; stopOnFailure?: boolean; allowHealing?: boolean } = {}
): Promise<StepReport[]> {
  const reports: StepReport[] = [];

  for (const [index, step] of plan.steps.entries()) {
    const started = Date.now();

    try {
      const healed = await runStep(page, step, options.baseUrl ?? plan.baseUrl, options.allowHealing !== false);
      reports.push({
        index: index + 1,
        action: step.action,
        target: step.target,
        value: maskSecret(step.value, step.target),
        status: "passed",
        durationMs: Date.now() - started,
        healed
      });
    } catch (error) {
      reports.push({
        index: index + 1,
        action: step.action,
        target: step.target,
        value: maskSecret(step.value, step.target),
        status: "failed",
        durationMs: Date.now() - started,
        error: errorMessage(error)
      });

      if (options.stopOnFailure !== false) {
        break;
      }
    }
  }

  return reports;
}

export async function runPlan(plan: TestPlan, options: CliOptions): Promise<RunReport> {
  const startedAt = new Date();
  const runId = `${slugify(plan.id || plan.title)}-${startedAt.toISOString().replace(/[:.]/g, "-")}`;
  const runOutputDir = path.join(options.outputDir, runId);
  await mkdir(runOutputDir, { recursive: true });

  const normalizedPlan = normalizePlan({ ...plan, baseUrl: options.baseUrl ?? plan.baseUrl });
  const cacheDb = new WebTestCache(rootDir);
  await cacheDb.ensureDirectories();
  const cacheIdentity = createCacheIdentity({
    plan: normalizedPlan,
    baseUrl: normalizedPlan.baseUrl,
    storageState: options.storageState,
    playwrightVersion: getPackageVersion("@playwright/test")
  });
  const cacheKey = cacheIdentity.cacheKey;
  const cacheEntry = cacheDb.getEntry(cacheKey);
  const cacheHit = Boolean(cacheEntry);
  const planSnapshotPath = cacheDb.planPath(normalizedPlan.id, cacheKey);
  const runPlanSnapshotPath = path.join(runOutputDir, "plan.snapshot.json");
  await mkdir(path.dirname(planSnapshotPath), { recursive: true });
  await writeJson(planSnapshotPath, normalizedPlan);
  await writeJson(runPlanSnapshotPath, normalizedPlan);

  const tracePath = path.join(runOutputDir, "trace.zip");
  const reportJsonPath = path.join(runOutputDir, "report.json");
  const reportMdPath = path.join(runOutputDir, "report.md");

  let cliReplay: RunReport["cliReplay"];
  if (cacheHit) {
    const cliResult = await runCliReplay(replaySpecPath, planSnapshotPath, runOutputDir, options);
    cliReplay = {
      attempted: true,
      passed: cliResult.passed,
      durationMs: cliResult.durationMs,
      stdout: cliResult.stdoutPath,
      stderr: cliResult.stderrPath,
      error: cliResult.error
    };
    if (cliResult.passed) {
      const cliReport = createCliPassReport({
        plan: normalizedPlan,
        startedAt,
        durationMs: cliResult.durationMs,
        cacheIdentity,
        cacheHit,
        replaySpecPath,
        planSnapshotPath,
        runOutputDir,
        reportJsonPath,
        reportMdPath,
        cliReplay
      });
      await writeJson(reportJsonPath, cliReport);
      await writeFile(reportMdPath, renderMarkdownReport(cliReport), "utf8");
      if (options.updateCache) {
        updateReplayCache(cacheDb, cacheIdentity, normalizedPlan, relative(replaySpecPath), cliReport);
      }
      return cliReport;
    }
  }

  const browser = await chromium.launch({ headless: !options.headed });
  const contextOptions: BrowserContextOptions = {};
  if (options.storageState) {
    contextOptions.storageState = options.storageState;
  }

  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const steps: StepReport[] = [];
  let screenshotPath: string | undefined;
  let pageSummaryPath: string | undefined;
  let pageFingerprintPath: string | undefined;
  let traceWritten = false;
  let topLevelError: string | undefined;

  try {
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    steps.push(...(await executePlanOnPage(page, normalizedPlan, { baseUrl: normalizedPlan.baseUrl })));
    await context.tracing.stop({ path: tracePath });
    traceWritten = true;

    if (steps.some((step) => step.status === "failed")) {
      const failureScreenshotPath = path.join(runOutputDir, "failure.png");
      const failurePageSummaryPath = path.join(runOutputDir, "page-summary.json");
      await page.screenshot({ path: failureScreenshotPath, fullPage: true }).catch(() => undefined);
      await writeJson(failurePageSummaryPath, await collectPageSummary(page));
      screenshotPath = failureScreenshotPath;
      pageSummaryPath = failurePageSummaryPath;
    }
  } catch (error) {
    topLevelError = errorMessage(error);
    await context.tracing.stop({ path: tracePath }).then(() => {
      traceWritten = true;
    }).catch(() => undefined);
  } finally {
    const fingerprintPath = path.join(runOutputDir, "page-fingerprint.json");
    await writeJson(fingerprintPath, await collectPageFingerprint(page)).then(() => {
      pageFingerprintPath = fingerprintPath;
    }).catch(() => undefined);
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }

  const healing = steps.flatMap((step) => (step.healed ? [step.healed] : []));
  const failedStep = steps.find((step) => step.status === "failed");
  const status: RunReport["status"] = failedStep || topLevelError ? "failed" : healing.length > 0 ? "healed" : "passed";
  const healingSuggestionsPath = healing.length > 0 ? path.join(runOutputDir, "healing-suggestions.json") : undefined;
  if (healingSuggestionsPath) {
    await writeJson(healingSuggestionsPath, {
      caseId: normalizedPlan.id,
      generatedAt: new Date().toISOString(),
      suggestions: healing
    });
  }
  const report: RunReport = {
    id: normalizedPlan.id,
    title: normalizedPlan.title,
    status,
    classification: classifyRun(status, failedStep, topLevelError),
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    engine: "programmatic",
    baseUrl: normalizedPlan.baseUrl,
    cache: {
      key: cacheKey,
      hit: cacheHit,
      specPath: relative(replaySpecPath),
      planHash: cacheIdentity.planHash,
      appVersion: cacheIdentity.appVersion,
      environment: cacheIdentity.environment,
      runnerVersion: cacheIdentity.runnerVersion,
      playwrightVersion: cacheIdentity.playwrightVersion
    },
    cliReplay,
    artifacts: {
      outputDir: relative(runOutputDir),
      reportJson: relative(reportJsonPath),
      reportMd: relative(reportMdPath),
      trace: traceWritten ? relative(tracePath) : undefined,
      screenshot: screenshotPath ? relative(screenshotPath) : undefined,
      pageSummary: pageSummaryPath ? relative(pageSummaryPath) : undefined,
      pageFingerprint: pageFingerprintPath ? relative(pageFingerprintPath) : undefined,
      healingSuggestions: healingSuggestionsPath ? relative(healingSuggestionsPath) : undefined,
      replaySpec: relative(replaySpecPath),
      planSnapshot: relative(runPlanSnapshotPath)
    },
    steps,
    healing,
    error: topLevelError ?? failedStep?.error
  };

  await writeJson(reportJsonPath, report);
  await writeFile(reportMdPath, renderMarkdownReport(report), "utf8");

  if (options.updateCache) {
    updateReplayCache(cacheDb, cacheIdentity, normalizedPlan, relative(replaySpecPath), report);
  }

  return report;
}

async function runCliReplay(
  specPath: string,
  planFilePath: string,
  runOutputDir: string,
  options: CliOptions
): Promise<CliReplayResult> {
  const started = Date.now();
  const cliOutputDir = path.join(runOutputDir, "playwright-output");
  const stdoutPath = path.join(runOutputDir, "playwright-cli.stdout.json");
  const stderrPath = path.join(runOutputDir, "playwright-cli.stderr.log");
  const playwrightBin = path.join(rootDir, "node_modules", ".bin", process.platform === "win32" ? "playwright.cmd" : "playwright");
  const args = [
    "test",
    relative(specPath),
    "--reporter=json",
    `--output=${cliOutputDir}`
  ];

  if (options.headed) {
    args.push("--headed");
  }

  const env = {
    ...process.env,
    WEB_TEST_ALLOW_HEALING: "false",
    WEB_TEST_PLAN_FILE: planFilePath,
    ...(options.baseUrl || process.env.WEB_TEST_BASE_URL
      ? { WEB_TEST_BASE_URL: options.baseUrl || process.env.WEB_TEST_BASE_URL }
      : {}),
    ...(options.storageState || process.env.WEB_TEST_STORAGE_STATE
      ? { WEB_TEST_STORAGE_STATE: options.storageState || process.env.WEB_TEST_STORAGE_STATE }
      : {})
  };

  try {
    const result = await execFileAsync(playwrightBin, args, {
      cwd: rootDir,
      env,
      shell: process.platform === "win32",
      maxBuffer: 20 * 1024 * 1024
    });
    await writeFile(stdoutPath, result.stdout, "utf8");
    await writeFile(stderrPath, result.stderr, "utf8");
    return {
      passed: true,
      durationMs: Date.now() - started,
      stdoutPath: relative(stdoutPath),
      stderrPath: relative(stderrPath)
    };
  } catch (error) {
    const cliError = error as { stdout?: string; stderr?: string; message?: string };
    await writeFile(stdoutPath, cliError.stdout ?? "", "utf8");
    await writeFile(stderrPath, cliError.stderr ?? cliError.message ?? "", "utf8");
    return {
      passed: false,
      durationMs: Date.now() - started,
      stdoutPath: relative(stdoutPath),
      stderrPath: relative(stderrPath),
      error: cliError.message
    };
  }
}

function createCliPassReport(input: {
  plan: TestPlan;
  startedAt: Date;
  durationMs: number;
  cacheIdentity: CacheIdentity;
  cacheHit: boolean;
  replaySpecPath: string;
  planSnapshotPath: string;
  runOutputDir: string;
  reportJsonPath: string;
  reportMdPath: string;
  cliReplay: NonNullable<RunReport["cliReplay"]>;
}): RunReport {
  return {
    id: input.plan.id,
    title: input.plan.title,
    status: "passed",
    classification: "passed",
    startedAt: input.startedAt.toISOString(),
    durationMs: input.durationMs,
    engine: "playwright-cli",
    baseUrl: input.plan.baseUrl,
    cache: {
      key: input.cacheIdentity.cacheKey,
      hit: input.cacheHit,
      specPath: relative(input.replaySpecPath),
      planHash: input.cacheIdentity.planHash,
      appVersion: input.cacheIdentity.appVersion,
      environment: input.cacheIdentity.environment,
      runnerVersion: input.cacheIdentity.runnerVersion,
      playwrightVersion: input.cacheIdentity.playwrightVersion
    },
    cliReplay: input.cliReplay,
    artifacts: {
      outputDir: relative(input.runOutputDir),
      reportJson: relative(input.reportJsonPath),
      reportMd: relative(input.reportMdPath),
      replaySpec: relative(input.replaySpecPath),
      planSnapshot: relative(input.planSnapshotPath)
    },
    steps: input.plan.steps.map((step, index) => ({
      index: index + 1,
      action: step.action,
      target: step.target,
      value: maskSecret(step.value, step.target),
      status: "passed",
      durationMs: 0
    })),
    healing: []
  };
}

async function runStep(page: Page, step: TestStep, baseUrl: string | undefined, allowHealing: boolean): Promise<LocatorHeal | undefined> {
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

async function resolveLocator(
  page: Page,
  target: string,
  timeout: number,
  allowHealing: boolean
): Promise<{ locator: Locator; healed?: LocatorHeal }> {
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

function resolveLocatorCollection(page: Page, target: string): Locator {
  if (looksLikeSelector(target)) {
    return page.locator(target);
  }
  return page.getByText(target, { exact: false });
}

function buildPreferredCandidates(page: Page, target: string): Array<{ locator: Locator; healed?: LocatorHeal }> {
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

async function collectLocatorCandidates(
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

async function isUsable(locator: Locator, timeout: number): Promise<boolean> {
  try {
    await locator.waitFor({ state: "visible", timeout });
    return (await locator.count()) > 0;
  } catch {
    return false;
  }
}

async function collectPageSummary(page: Page): Promise<unknown> {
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

async function collectPageFingerprint(page: Page): Promise<unknown> {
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

async function readPlanFromInput(options: CliOptions): Promise<TestPlan> {
  if (options.planPath) {
    return normalizePlan(JSON.parse(await readFile(path.resolve(options.planPath), "utf8")) as TestPlan);
  }
  if (options.casePath) {
    return normalizePlan(parseMarkdownCase(await readFile(path.resolve(options.casePath), "utf8"), options.casePath));
  }
  throw new Error("Provide --plan <plan.json> or --case <case.md>.");
}

function parseMarkdownCase(markdown: string, sourcePath: string): TestPlan {
  const lines = markdown.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const title = lines.find((line) => line.startsWith("#"))?.replace(/^#+\s*/, "") || path.basename(sourcePath, path.extname(sourcePath));
  const baseUrlLine = lines.find((line) => /^(base url|baseUrl|站点|地址)[:：]/i.test(line));
  const baseUrl = baseUrlLine?.replace(/^(base url|baseUrl|站点|地址)[:：]\s*/i, "").trim();
  const steps = lines
    .filter((line) => /^(-|\d+[.)])\s+/.test(line))
    .map((line) => line.replace(/^(-|\d+[.)])\s+/, ""))
    .map(parseStepLine);

  return {
    id: slugify(title),
    title,
    baseUrl,
    steps
  };
}

function parseStepLine(line: string): TestStep {
  const normalized = line.trim();
  const fillMatch = normalized.match(/^(fill|type|input|填写|输入)\s+(.+?)\s*=\s*(.+)$/i);
  if (fillMatch) {
    return { action: "fill", target: unquote(fillMatch[2]), value: unquote(fillMatch[3]) };
  }

  const clickMatch = normalized.match(/^(click|点击|点按)\s+(.+)$/i);
  if (clickMatch) {
    return { action: "click", target: unquote(clickMatch[2]) };
  }

  const gotoMatch = normalized.match(/^(goto|open|visit|打开|访问)\s+(.+)$/i);
  if (gotoMatch) {
    return { action: "goto", value: unquote(gotoMatch[2]) };
  }

  const expectVisibleMatch = normalized.match(/^(expect visible|see|看到|期望可见|期望看到)\s+(.+)$/i);
  if (expectVisibleMatch) {
    return { action: "expectVisible", target: unquote(expectVisibleMatch[2]) };
  }

  const expectTextMatch = normalized.match(/^(expect text|期望文本)\s+(.+?)\s*=\s*(.+)$/i);
  if (expectTextMatch) {
    return { action: "expectText", target: unquote(expectTextMatch[2]), value: unquote(expectTextMatch[3]) };
  }

  const waitMatch = normalized.match(/^(wait|等待)\s+(\d+)$/i);
  if (waitMatch) {
    return { action: "wait", value: waitMatch[2] };
  }

  const waitForLinkMatch = normalized.match(/^(wait for link|等待链接)\s+(.+)$/i);
  if (waitForLinkMatch) {
    return { action: "waitForLink", target: unquote(waitForLinkMatch[2]) };
  }

  const firstLinkMatch = normalized.match(/^(open first link|first link|打开第一个链接|打开首个链接)\s+(.+)$/i);
  if (firstLinkMatch) {
    return { action: "openFirstLink", target: unquote(firstLinkMatch[2]) };
  }

  const randomLinkMatch = normalized.match(/^(open random link|random link|随机打开链接|随机打开)\s+(.+)$/i);
  if (randomLinkMatch) {
    return { action: "openRandomLink", target: unquote(randomLinkMatch[2]) };
  }

  if (/^(expect video playing|video playing|检查视频播放|检查播放成功)$/i.test(normalized)) {
    return { action: "expectVideoPlaying" };
  }

  throw new Error(`Cannot parse test step: ${line}`);
}

function normalizePlan(plan: TestPlan): TestPlan {
  if (!plan.title) {
    throw new Error("Test plan requires a title.");
  }
  if (!Array.isArray(plan.steps) || plan.steps.length === 0) {
    throw new Error("Test plan requires at least one step.");
  }

  return {
    ...plan,
    id: slugify(plan.id || plan.title),
    steps: plan.steps.map((step) => ({ ...step, action: step.action }))
  };
}

function updateReplayCache(
  cache: WebTestCache,
  identity: CacheIdentity,
  plan: TestPlan,
  specPath: string,
  report: RunReport
): void {
  cache.upsertEntry({
    identity,
    title: plan.title,
    planJson: stableStringify(plan),
    specPath,
    baseUrl: plan.baseUrl,
    status: report.status,
    durationMs: report.durationMs,
    failureClass: report.classification,
    artifactPath: report.artifacts.outputDir,
    healedLocatorsJson: JSON.stringify(report.healing)
  });

  cache.insertRun({
    cacheKey: identity.cacheKey,
    caseId: identity.caseId,
    status: report.status,
    classification: report.classification,
    engine: report.engine,
    startedAt: report.startedAt,
    durationMs: report.durationMs,
    artifactPath: report.artifacts.outputDir,
    cliReplayJson: report.cliReplay ? JSON.stringify(report.cliReplay) : undefined,
    error: report.error
  });
}

function renderMarkdownReport(report: RunReport): string {
  const lines = [
    `# ${report.title}`,
    "",
    `Status: ${report.status}`,
    `Classification: ${report.classification}`,
    `Engine: ${report.engine}`,
    `Started: ${report.startedAt}`,
    `Duration: ${report.durationMs}ms`,
    `Cache: ${report.cache.hit ? "hit" : "miss"} (${report.cache.key})`,
    report.cliReplay
      ? `CLI replay: ${report.cliReplay.passed ? "passed" : "failed"} (${report.cliReplay.durationMs}ms)`
      : "CLI replay: skipped",
    ""
  ];

  if (report.error) {
    lines.push(`Error: ${report.error}`, "");
  }

  lines.push("## Steps", "");
  for (const step of report.steps) {
    const target = step.target ? ` target="${step.target}"` : "";
    const healed = step.healed ? ` healed="${step.healed.replacement}"` : "";
    const error = step.error ? ` error="${step.error.replace(/\r?\n/g, " ").slice(0, 180)}"` : "";
    lines.push(`- ${step.index}. ${step.status} ${step.action}${target}${healed}${error}`);
  }

  if (report.healing.length > 0) {
    lines.push("", "## Healing", "");
    for (const heal of report.healing) {
      lines.push(`- ${heal.original} -> ${heal.replacement} via ${heal.strategy}`);
    }
  }

  lines.push("", "## Artifacts", "");
  lines.push(`- JSON: ${report.artifacts.reportJson}`);
  lines.push(`- Replay spec: ${report.artifacts.replaySpec}`);
  lines.push(`- Plan snapshot: ${report.artifacts.planSnapshot}`);
  if (report.artifacts.trace) lines.push(`- Trace: ${report.artifacts.trace}`);
  if (report.artifacts.screenshot) lines.push(`- Screenshot: ${report.artifacts.screenshot}`);
  if (report.artifacts.pageSummary) lines.push(`- Page summary: ${report.artifacts.pageSummary}`);
  if (report.artifacts.pageFingerprint) lines.push(`- Page fingerprint: ${report.artifacts.pageFingerprint}`);
  if (report.artifacts.healingSuggestions) lines.push(`- Healing suggestions: ${report.artifacts.healingSuggestions}`);

  return `${lines.join("\n")}\n`;
}

function classifyRun(
  status: RunReport["status"],
  failedStep?: StepReport,
  topLevelError?: string
): RunReport["classification"] {
  if (status === "passed") return "passed";
  if (status === "healed") return "healed";
  const message = `${failedStep?.error ?? ""} ${topLevelError ?? ""}`.toLowerCase();
  if (message.includes("locator-drift") || message.includes("locator")) return "locator-drift";
  if (failedStep?.action.startsWith("expect") || message.includes("expect")) return "assertion-failed";
  return "environment-failed";
}

function parseCliArgs(argv: string[]): CliOptions {
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) continue;
    const [rawKey, inlineValue] = arg.slice(2).split("=", 2);
    const nextValue = inlineValue ?? (argv[index + 1]?.startsWith("--") ? undefined : argv[++index]);
    values.set(rawKey, nextValue ?? "true");
  }

  return {
    planPath: values.get("plan"),
    casePath: values.get("case"),
    baseUrl: values.get("base-url") ?? process.env.WEB_TEST_BASE_URL,
    headed: parseBoolean(values.get("headed"), false),
    outputDir: path.resolve(values.get("output-dir") ?? defaultOutputDir),
    updateCache: parseBoolean(values.get("update-cache"), true),
    storageState: values.get("storage-state")
  };
}

function resolveUrl(value: string, baseUrl?: string): string {
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  if (!baseUrl) {
    return value;
  }
  return new URL(value, baseUrl).toString();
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

function looksLikeSelector(target: string): boolean {
  return /^(css=|xpath=|\/{2}|\.|#|\[|[a-z][a-z0-9-]*(#|\.|\[|>))/i.test(target);
}

function tokenize(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9\u4e00-\u9fa5]+/).filter(Boolean);
}

function similarity(left: string[], right: string[]): number {
  if (left.length === 0 || right.length === 0) return 0;
  const rightSet = new Set(right);
  const overlap = left.filter((token) => rightSet.has(token)).length;
  const contains = right.join(" ").includes(left.join(" ")) || left.join(" ").includes(right.join(" ")) ? 0.25 : 0;
  return overlap / Math.max(left.length, right.length) + contains;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "web-test";
}

function unquote(value: string): string {
  return value.trim().replace(/^["'`]|["'`]$/g, "");
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return !["false", "0", "no", "off"].includes(value.toLowerCase());
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cssEscape(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`);
}

function maskSecret(value: string | undefined, hint?: string): string | undefined {
  if (!value) return value;
  return /(password|secret|token|key)/i.test(`${hint ?? ""} ${value}`) ? "***" : value;
}

function hashObject(value: unknown): string {
  return createHash("sha256").update(stableStringify(value)).digest("hex").slice(0, 16);
}

function relative(value: string): string {
  return path.relative(rootDir, value).replace(/\\/g, "/");
}

function getPackageVersion(packageName: string): string {
  try {
    return (require(`${packageName}/package.json`) as { version?: string }).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function main(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(2));
  const plan = await readPlanFromInput(options);
  const report = await runPlan(plan, options);
  process.stdout.write(`${renderMarkdownReport(report)}\n`);
  process.exitCode = report.status === "failed" ? 1 : 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error) => {
    process.stderr.write(`${errorMessage(error)}\n`);
    process.exitCode = 1;
  });
}
