import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { CacheIdentity } from "../cache-key";
import { stableStringify } from "../cache-key";
import { WebTestCache } from "../cache-db";
import type { CliOptions, RunReport, TestPlan } from "../types";
import { maskSecret, relativeTo } from "../shared/utils";

const execFileAsync = promisify(execFile);

export interface CliReplayResult {
  passed: boolean;
  durationMs: number;
  stdoutPath: string;
  stderrPath: string;
  error?: string;
}

export async function runCliReplay(
  rootDir: string,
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
    relativeTo(rootDir, specPath),
    "--reporter=json",
    `--output=${cliOutputDir}`
  ];

  if (options.headed) {
    args.push("--headed");
  }
  if (options.project) {
    args.push(`--project=${options.project}`);
  }

  const env = {
    ...process.env,
    WEB_TEST_ALLOW_HEALING: "false",
    WEB_TEST_PLAN_FILE: planFilePath,
    ...(options.browserProfile ? { WEB_TEST_BROWSER_PROFILE: options.browserProfile } : {}),
    ...(options.project ? { WEB_TEST_PROJECT: options.project } : {}),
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
      stdoutPath: relativeTo(rootDir, stdoutPath),
      stderrPath: relativeTo(rootDir, stderrPath)
    };
  } catch (error) {
    const cliError = error as { stdout?: string; stderr?: string; message?: string };
    await writeFile(stdoutPath, cliError.stdout ?? "", "utf8");
    await writeFile(stderrPath, cliError.stderr ?? cliError.message ?? "", "utf8");
    return {
      passed: false,
      durationMs: Date.now() - started,
      stdoutPath: relativeTo(rootDir, stdoutPath),
      stderrPath: relativeTo(rootDir, stderrPath),
      error: cliError.message
    };
  }
}

export function createCliPassReport(input: {
  rootDir: string;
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
    failureClass: "unknown",
    startedAt: input.startedAt.toISOString(),
    durationMs: input.durationMs,
    engine: "playwright-cli",
    baseUrl: input.plan.baseUrl,
    cache: {
      key: input.cacheIdentity.cacheKey,
      hit: input.cacheHit,
      specPath: relativeTo(input.rootDir, input.replaySpecPath),
      planHash: input.cacheIdentity.planHash,
      appVersion: input.cacheIdentity.appVersion,
      environment: input.cacheIdentity.environment,
      runnerVersion: input.cacheIdentity.runnerVersion,
      playwrightVersion: input.cacheIdentity.playwrightVersion,
      browserProfile: input.cacheIdentity.browserProfile,
      project: input.cacheIdentity.project,
      storageStateHash: input.cacheIdentity.authStateHash
    },
    cliReplay: input.cliReplay,
    artifacts: {
      outputDir: relativeTo(input.rootDir, input.runOutputDir),
      reportJson: relativeTo(input.rootDir, input.reportJsonPath),
      reportMd: relativeTo(input.rootDir, input.reportMdPath),
      replaySpec: relativeTo(input.rootDir, input.replaySpecPath),
      planSnapshot: relativeTo(input.rootDir, input.planSnapshotPath)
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

export async function writePlanSnapshots(cacheDb: WebTestCache, plan: TestPlan, runOutputDir: string, cacheKey: string): Promise<{
  planSnapshotPath: string;
  runPlanSnapshotPath: string;
}> {
  const planSnapshotPath = cacheDb.planPath(plan.id, cacheKey);
  const runPlanSnapshotPath = path.join(runOutputDir, "plan.snapshot.json");
  await mkdir(path.dirname(planSnapshotPath), { recursive: true });
  await writeFile(planSnapshotPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
  await writeFile(runPlanSnapshotPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
  return { planSnapshotPath, runPlanSnapshotPath };
}

export function updateReplayCache(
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
    failureClass: report.failureClass,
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
