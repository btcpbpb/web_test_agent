import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { filterRecords, loadCaseRecords, readOption } from "./case-registry";
import { writeDashboard } from "./report-dashboard";
import { runPlan, type RunReport } from "./runner";

interface CaseRunSummary {
  id: string;
  title: string;
  file: string;
  status: RunReport["status"];
  classification: RunReport["classification"];
  engine: RunReport["engine"];
  durationMs: number;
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
  const bail = args.includes("--bail");

  const records = filterRecords(await loadCaseRecords(casesDir), {
    owner: readOption(args, "--owner"),
    priority: readOption(args, "--priority"),
    stability: readOption(args, "--stability"),
    environment: readOption(args, "--environment"),
    tag: readOption(args, "--tag"),
    text: readOption(args, "--text")
  });

  await mkdir(suiteDir, { recursive: true });
  const summaries: CaseRunSummary[] = [];

  for (const record of records) {
    process.stdout.write(`=== Running ${record.plan.id} (${record.relativePath}) ===\n`);
    const report = await runPlan(record.plan, {
      planPath: record.filePath,
      headed,
      outputDir,
      updateCache,
      baseUrl: readOption(args, "--base-url") ?? process.env.WEB_TEST_BASE_URL,
      storageState: readOption(args, "--storage-state")
    });

    summaries.push({
      id: record.plan.id,
      title: record.plan.title,
      file: record.relativePath,
      status: report.status,
      classification: report.classification,
      engine: report.engine,
      durationMs: report.durationMs,
      report: report.artifacts.reportJson,
      error: report.error
    });

    process.stdout.write(`${report.status.toUpperCase()} ${record.plan.id} (${report.durationMs}ms, ${report.engine})\n`);
    if (bail && report.status === "failed") break;
  }

  const aggregate = {
    generatedAt: new Date().toISOString(),
    casesDir,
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
    lines.push(`- ${summary.status.toUpperCase()} ${summary.id} (${summary.durationMs}ms, ${summary.engine})`);
    if (summary.error) lines.push(`  Error: ${summary.error.replace(/\r?\n/g, " ").slice(0, 240)}`);
    lines.push(`  Report: ${summary.report}`);
  }

  return `${lines.join("\n")}\n`;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return !["false", "0", "no", "off"].includes(value.toLowerCase());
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
