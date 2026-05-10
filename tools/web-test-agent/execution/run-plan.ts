import { chromium, devices, firefox, webkit, type BrowserContextOptions } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCacheIdentity } from "../cache-key";
import { WebTestCache } from "../cache-db";
import { createCliPassReport, runCliReplay, updateReplayCache, writePlanSnapshots } from "../cache/replay-cache";
import { classifyRunFailure } from "../classification/failure-classifier";
import { collectPageFingerprint, collectPageSummary } from "../diagnostics/page-observation";
import { executePlanOnPage } from "./execute-plan";
import { collectHealedLocators } from "../healing/locator-healing";
import { renderMarkdownReport } from "../reports/markdown-report";
import type { BrowserProfileName, CliOptions, RunReport, StepReport, TestPlan, TestStep } from "../types";
import { errorMessage, parseBoolean, relativeTo, slugify, unquote, writeJson } from "../shared/utils";

const require = createRequire(import.meta.url);

export const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const replaySpecPath = path.join(rootDir, "tests/e2e/web-agent.replay.spec.ts");
export const defaultOutputDir = path.join(rootDir, "test-results/web-agent/runs");

export async function runPlan(plan: TestPlan, options: CliOptions): Promise<RunReport> {
  const startedAt = new Date();
  const runId = `${slugify(plan.id || plan.title)}-${startedAt.toISOString().replace(/[:.]/g, "-")}`;
  const runOutputDir = path.join(options.outputDir, runId);
  await mkdir(runOutputDir, { recursive: true });

  const normalizedPlan = normalizePlan({ ...plan, baseUrl: options.baseUrl ?? plan.baseUrl });
  const cacheDb = new WebTestCache(rootDir);
  await cacheDb.ensureDirectories();
  const browserProfile = resolveBrowserProfile(options);
  const project = options.project ?? process.env.WEB_TEST_PROJECT ?? browserProfile;
  const cacheIdentity = createCacheIdentity({
    plan: normalizedPlan,
    baseUrl: normalizedPlan.baseUrl,
    storageState: options.storageState,
    playwrightVersion: getPackageVersion("@playwright/test"),
    browserProfile,
    project
  });
  const cacheKey = cacheIdentity.cacheKey;
  const cacheEntry = cacheDb.getEntry(cacheKey);
  const cacheHit = Boolean(cacheEntry);
  const { planSnapshotPath, runPlanSnapshotPath } = await writePlanSnapshots(cacheDb, normalizedPlan, runOutputDir, cacheKey);

  const tracePath = path.join(runOutputDir, "trace.zip");
  const reportJsonPath = path.join(runOutputDir, "report.json");
  const reportMdPath = path.join(runOutputDir, "report.md");
  const runObservationDir = path.join(runOutputDir, "observations");
  const cacheObservationDir = cacheDb.observationPath(normalizedPlan.id, cacheKey);

  let cliReplay: RunReport["cliReplay"];
  if (cacheHit && options.preferCliReplay !== false) {
    const cliResult = await runCliReplay(rootDir, replaySpecPath, planSnapshotPath, runOutputDir, {
      ...options,
      browserProfile,
      project
    });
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
        rootDir,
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
        updateReplayCache(cacheDb, cacheIdentity, normalizedPlan, relativeTo(rootDir, replaySpecPath), cliReport);
      }
      return cliReport;
    }
  }

  const browserType = browserTypeForProfile(browserProfile);
  const browser = await browserType.launch({ headless: !options.headed });
  const contextOptions = contextOptionsForProfile(browserProfile);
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
    steps.push(...(await executePlanOnPage(page, normalizedPlan, {
      baseUrl: normalizedPlan.baseUrl,
      rootDir,
      observationDirs: {
        runDir: runObservationDir,
        cacheDir: cacheObservationDir
      }
    })));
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

  const healing = collectHealedLocators(steps);
  const failedStep = steps.find((step) => step.status === "failed");
  const status: RunReport["status"] = failedStep || topLevelError ? "failed" : healing.length > 0 ? "healed" : "passed";
  const failure = classifyRunFailure(status, failedStep, topLevelError);
  const stepObservationsPath = path.join(runOutputDir, "step-observations.json");
  await writeStepObservationIndex(stepObservationsPath, normalizedPlan.id, cacheKey, steps);
  await writeStepObservationIndex(path.join(cacheObservationDir, "step-observations.json"), normalizedPlan.id, cacheKey, steps).catch(() => undefined);

  const healingSuggestionsPath = healing.length > 0 ? path.join(runOutputDir, "healing-suggestions.json") : undefined;
  if (healingSuggestionsPath) {
    await writeJson(healingSuggestionsPath, {
      caseId: normalizedPlan.id,
      generatedAt: new Date().toISOString(),
      suggestions: healing
    });
  }
  const healedLocator = healing[0];
  const report: RunReport = {
    id: normalizedPlan.id,
    title: normalizedPlan.title,
    status,
    classification: failure.classification,
    failureClass: failure.failureClass,
    repairSuggestion: failure.repairSuggestion,
    healedLocator,
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    engine: "programmatic",
    baseUrl: normalizedPlan.baseUrl,
    cache: {
      key: cacheKey,
      hit: cacheHit,
      specPath: relativeTo(rootDir, replaySpecPath),
      planHash: cacheIdentity.planHash,
      appVersion: cacheIdentity.appVersion,
      environment: cacheIdentity.environment,
      runnerVersion: cacheIdentity.runnerVersion,
      playwrightVersion: cacheIdentity.playwrightVersion,
      browserProfile: cacheIdentity.browserProfile,
      project: cacheIdentity.project,
      storageStateHash: cacheIdentity.authStateHash
    },
    cliReplay,
    artifacts: {
      outputDir: relativeTo(rootDir, runOutputDir),
      reportJson: relativeTo(rootDir, reportJsonPath),
      reportMd: relativeTo(rootDir, reportMdPath),
      trace: traceWritten ? relativeTo(rootDir, tracePath) : undefined,
      screenshot: screenshotPath ? relativeTo(rootDir, screenshotPath) : undefined,
      pageSummary: pageSummaryPath ? relativeTo(rootDir, pageSummaryPath) : undefined,
      pageFingerprint: pageFingerprintPath ? relativeTo(rootDir, pageFingerprintPath) : undefined,
      stepObservations: relativeTo(rootDir, stepObservationsPath),
      healingSuggestions: healingSuggestionsPath ? relativeTo(rootDir, healingSuggestionsPath) : undefined,
      replaySpec: relativeTo(rootDir, replaySpecPath),
      planSnapshot: relativeTo(rootDir, runPlanSnapshotPath)
    },
    steps,
    healing,
    error: topLevelError ?? failedStep?.error
  };

  await writeJson(reportJsonPath, report);
  await writeFile(reportMdPath, renderMarkdownReport(report), "utf8");

  if (options.updateCache) {
    updateReplayCache(cacheDb, cacheIdentity, normalizedPlan, relativeTo(rootDir, replaySpecPath), report);
  }

  return report;
}

export async function readPlanFromInput(options: CliOptions): Promise<TestPlan> {
  if (options.planPath) {
    return normalizePlan(JSON.parse(await readFile(path.resolve(options.planPath), "utf8")) as TestPlan);
  }
  if (options.casePath) {
    return normalizePlan(parseMarkdownCase(await readFile(path.resolve(options.casePath), "utf8"), options.casePath));
  }
  throw new Error("Provide --plan <plan.json> or --case <case.md>.");
}

export function parseMarkdownCase(markdown: string, sourcePath: string): TestPlan {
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

export function normalizePlan(plan: TestPlan): TestPlan {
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

export function parseCliArgs(argv: string[]): CliOptions {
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
    storageState: values.get("storage-state"),
    preferCliReplay: parseBoolean(values.get("cli-replay"), true),
    project: values.get("project"),
    browserProfile: parseBrowserProfile(values.get("browser-profile"))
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

async function writeStepObservationIndex(filePath: string, caseId: string, cacheKey: string, steps: StepReport[]): Promise<void> {
  await writeJson(filePath, {
    caseId,
    cacheKey,
    generatedAt: new Date().toISOString(),
    observations: steps.map((step) => ({
      stepIndex: step.index,
      action: step.action,
      target: step.target,
      status: step.status,
      durationMs: step.durationMs,
      observation: step.observation
    }))
  });
}

function resolveBrowserProfile(options: CliOptions): BrowserProfileName {
  return options.browserProfile ?? parseBrowserProfile(options.project) ?? "chromium-desktop";
}

function parseBrowserProfile(value: string | undefined): BrowserProfileName | undefined {
  if (value === "chromium-desktop" || value === "firefox-desktop" || value === "webkit-desktop" || value === "chromium-mobile") {
    return value;
  }
  if (value === "chromium") return "chromium-desktop";
  if (value === "firefox") return "firefox-desktop";
  if (value === "webkit") return "webkit-desktop";
  return undefined;
}

function browserTypeForProfile(profile: BrowserProfileName): typeof chromium | typeof firefox | typeof webkit {
  if (profile === "firefox-desktop") return firefox;
  if (profile === "webkit-desktop") return webkit;
  return chromium;
}

function contextOptionsForProfile(profile: BrowserProfileName): BrowserContextOptions {
  if (profile === "chromium-mobile") {
    return { ...devices["Pixel 5"] };
  }
  if (profile === "firefox-desktop") {
    return { ...devices["Desktop Firefox"] };
  }
  if (profile === "webkit-desktop") {
    return { ...devices["Desktop Safari"] };
  }
  return { ...devices["Desktop Chrome"] };
}

function getPackageVersion(packageName: string): string {
  try {
    return (require(`${packageName}/package.json`) as { version?: string }).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

