import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { filterRecords, loadCaseRecords, readOption } from "./case-registry";
import { writeDashboard } from "./report-dashboard";
import { runPlan } from "./runner";
import type { BrowserProfileName, RunReport } from "./types";

interface CaseRunSummary {
  id: string;
  title: string;
  file: string;
  status: RunReport["status"];
  classification: RunReport["classification"];
  engine: RunReport["engine"];
  durationMs: number;
  attempts: number;
  report: string;
  error?: string;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const casesDir = readOption(args, "--cases-dir") ?? "tests/e2e/cases";
  const suiteDir = path.resolve(readOption(args, "--suite-dir") ?? readOption(args, "--aggregate-dir") ?? path.join("test-results/web-agent/suites", timestamp()));
  const outputDir = path.resolve(readOption(args, "--output-dir") ?? path.join(suiteDir, "cases"));
  const headed = parseBoolean(readOption(args, "--headed"), false);
  const updateCache = parseBoolean(readOption(args, "--update-cache"), true);
  const preferCliReplay = args.includes("--cli-replay");
  const retries = Number(readOption(args, "--retries") ?? 0);
  const workers = Math.max(1, Number(readOption(args, "--workers") ?? 1));
  const bail = args.includes("--bail");
  const includeQuarantined = args.includes("--include-quarantined") || Boolean(readOption(args, "--stability"));
  const project = readOption(args, "--project");
  const browserProfile = parseBrowserProfile(readOption(args, "--browser-profile") ?? project);

  const loadedRecords = filterRecords(await loadCaseRecords(casesDir), {
    owner: readOption(args, "--owner"),
    priority: readOption(args, "--priority"),
    stability: readOption(args, "--stability"),
    environment: readOption(args, "--environment"),
    tag: readOption(args, "--tag"),
    text: readOption(args, "--text")
  });
  const records = includeQuarantined
    ? loadedRecords
    : loadedRecords.filter((record) => record.plan.stability !== "quarantined");

  await mkdir(suiteDir, { recursive: true });
  const summaries: CaseRunSummary[] = [];

  let bailed = false;
  await runWithWorkers(records, workers, async (record) => {
    if (bailed) return;
    process.stdout.write(`=== Running ${record.plan.id} (${record.relativePath}) ===\n`);
    let report: RunReport | undefined;
    let attempts = 0;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      attempts = attempt + 1;
      if (attempt > 0) process.stdout.write(`Retry ${attempt}/${retries}: ${record.plan.id}\n`);
      report = await runPlan(record.plan, {
        planPath: record.filePath,
        headed,
        outputDir,
        updateCache,
        preferCliReplay,
        baseUrl: readOption(args, "--base-url") ?? process.env.WEB_TEST_BASE_URL,
        storageState: readOption(args, "--storage-state"),
        project,
        browserProfile
      });
      if (report && report.status !== "failed") break;
    }

    if (!report) throw new Error(`No report produced for ${record.plan.id}`);

    summaries.push({
      id: record.plan.id,
      title: record.plan.title,
      file: record.relativePath,
      status: report.status,
      classification: report.classification,
      engine: report.engine,
      durationMs: report.durationMs,
      attempts,
      report: report.artifacts.reportJson,
      error: report.error
    });

    process.stdout.write(`${report.status.toUpperCase()} ${record.plan.id} (${report.durationMs}ms, ${report.engine}, attempts=${attempts})\n`);
    if (bail && report.status === "failed") bailed = true;
  });

  const aggregate = {
    generatedAt: new Date().toISOString(),
    casesDir,
    filters: {
      owner: readOption(args, "--owner"),
      priority: readOption(args, "--priority"),
      stability: readOption(args, "--stability"),
      environment: readOption(args, "--environment"),
      tag: readOption(args, "--tag"),
      text: readOption(args, "--text"),
      includeQuarantined,
      retries,
      workers,
      project,
      browserProfile
    },
    total: summaries.length,
    passed: summaries.filter((summary) => summary.status !== "failed").length,
    failed: summaries.filter((summary) => summary.status === "failed").length,
    summaries
  };

  const jsonPath = path.join(suiteDir, "report.json");
  const mdPath = path.join(suiteDir, "report.md");
  const htmlPath = path.join(suiteDir, "report.html");
  await writeFile(jsonPath, `${JSON.stringify(aggregate, null, 2)}\n`, "utf8");
  await writeFile(mdPath, renderMarkdown(aggregate), "utf8");
  await writeDashboard(aggregate, htmlPath);

  process.stdout.write(`Aggregate JSON: ${toPosix(path.relative(process.cwd(), jsonPath))}\n`);
  process.stdout.write(`Aggregate Markdown: ${toPosix(path.relative(process.cwd(), mdPath))}\n`);
  process.stdout.write(`Aggregate HTML: ${toPosix(path.relative(process.cwd(), htmlPath))}\n`);
  process.stdout.write(`Completed ${aggregate.total} cases; failed: ${aggregate.failed}\n`);
  process.exitCode = aggregate.failed > 0 ? 1 : 0;
}

function renderMarkdown(aggregate: {
  generatedAt: string;
  total: number;
  passed: number;
  failed: number;
  summaries: CaseRunSummary[];
}): string {
  const lines = [
    "# Web Agent Aggregate Report",
    "",
    `Generated: ${aggregate.generatedAt}`,
    `Total: ${aggregate.total}`,
    `Passed: ${aggregate.passed}`,
    `Failed: ${aggregate.failed}`,
    "",
    "## Cases",
    ""
  ];

  for (const summary of aggregate.summaries) {
    lines.push(`- ${summary.status.toUpperCase()} ${summary.id} (${summary.durationMs}ms, ${summary.engine}, attempts=${summary.attempts})`);
    if (summary.error) lines.push(`  Error: ${summary.error.replace(/\r?\n/g, " ").slice(0, 240)}`);
    lines.push(`  Report: ${summary.report}`);
  }

  return `${lines.join("\n")}\n`;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return !["false", "0", "no", "off"].includes(value.toLowerCase());
}

async function runWithWorkers<T>(items: T[], workers: number, runItem: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const workerCount = Math.min(workers, items.length || 1);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (index < items.length) {
      const current = items[index++];
      await runItem(current);
    }
  }));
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

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function toPosix(value: string): string {
  return value.replace(/\\/g, "/");
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
