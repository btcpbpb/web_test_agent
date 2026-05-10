import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { readOption } from "./case-registry";

export interface AggregateReport {
  generatedAt: string;
  total: number;
  passed: number;
  failed: number;
  summaries: Array<{
    id: string;
    title: string;
    file: string;
    status: string;
    classification: string;
    engine: string;
    durationMs: number;
    attempts?: number;
    report: string;
    error?: string;
  }>;
}

export async function writeDashboard(report: AggregateReport, outputPath: string): Promise<void> {
  await writeFile(outputPath, renderDashboard(report), "utf8");
}

function renderDashboard(report: AggregateReport): string {
  const passRate = report.total === 0 ? 0 : Math.round((report.passed / report.total) * 100);
  const classifications = countBy(report.summaries.map((summary) => summary.classification));
  const engines = countBy(report.summaries.map((summary) => summary.engine));
  const rows = report.summaries.map((summary) => `
    <tr class="${summary.status === "failed" ? "failed" : "passed"}">
      <td>${escapeHtml(summary.status.toUpperCase())}</td>
      <td>${escapeHtml(summary.id)}</td>
      <td>${escapeHtml(summary.title)}</td>
      <td>${escapeHtml(summary.engine)}</td>
      <td>${summary.durationMs}</td>
      <td>${summary.attempts ?? 1}</td>
      <td><a href="${escapeAttribute(relativeLink(summary.report))}">report.json</a></td>
      <td>${escapeHtml(summary.error ?? "")}</td>
    </tr>`).join("");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Web Agent Report</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 24px; color: #17202a; }
      .cards { display: flex; gap: 12px; margin: 16px 0 24px; }
      .card { border: 1px solid #d0d7de; border-radius: 8px; padding: 12px 16px; min-width: 120px; }
      .card strong { display: block; font-size: 24px; margin-top: 4px; }
      .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; margin-bottom: 24px; }
      .panel { border: 1px solid #d0d7de; border-radius: 8px; padding: 12px 16px; }
      .panel h2 { margin: 0 0 8px; font-size: 16px; }
      .pill { display: inline-block; margin: 4px 6px 4px 0; padding: 4px 8px; border-radius: 999px; background: #eef2f7; }
      table { border-collapse: collapse; width: 100%; }
      th, td { border-bottom: 1px solid #d0d7de; padding: 8px; text-align: left; vertical-align: top; }
      th { background: #f6f8fa; }
      tr.failed td:first-child { color: #b42318; font-weight: bold; }
      tr.passed td:first-child { color: #1a7f37; font-weight: bold; }
      .error { max-width: 420px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    </style>
  </head>
  <body>
    <h1>Web Agent Aggregate Report</h1>
    <p>Generated: ${escapeHtml(report.generatedAt)}</p>
    <div class="cards">
      <div class="card">Total<strong>${report.total}</strong></div>
      <div class="card">Passed<strong>${report.passed}</strong></div>
      <div class="card">Failed<strong>${report.failed}</strong></div>
      <div class="card">Pass Rate<strong>${passRate}%</strong></div>
    </div>
    <div class="summary-grid">
      <section class="panel">
        <h2>Failure Classification</h2>
        ${renderPills(classifications)}
      </section>
      <section class="panel">
        <h2>Execution Engine</h2>
        ${renderPills(engines)}
      </section>
    </div>
    <table>
      <thead>
        <tr>
          <th>Status</th>
          <th>ID</th>
          <th>Title</th>
          <th>Engine</th>
          <th>Duration ms</th>
          <th>Attempts</th>
          <th>Report</th>
          <th>Error</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  </body>
</html>
`;
}

function countBy(values: string[]): Record<string, number> {
  return values.reduce<Record<string, number>>((accumulator, value) => {
    accumulator[value] = (accumulator[value] ?? 0) + 1;
    return accumulator;
  }, {});
}

function renderPills(values: Record<string, number>): string {
  const entries = Object.entries(values);
  if (entries.length === 0) return "<span class=\"pill\">none: 0</span>";
  return entries
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, count]) => `<span class="pill">${escapeHtml(key)}: ${count}</span>`)
    .join("");
}

function relativeLink(value: string): string {
  const normalized = value.replace(/\\/g, "/");
  const marker = "/suites/";
  const index = normalized.indexOf(marker);
  if (index >= 0) {
    const afterSuite = normalized.slice(index + marker.length);
    const parts = afterSuite.split("/");
    return parts.slice(1).join("/");
  }
  return normalized;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[char] ?? char);
}

function escapeAttribute(value: string): string {
  return escapeHtml(value);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const input = readOption(args, "--input");
  if (!input) throw new Error("Provide --input <aggregate-report.json>.");
  const output = readOption(args, "--output") ?? path.join(path.dirname(input), "report.html");
  const report = JSON.parse(await readFile(path.resolve(input), "utf8")) as AggregateReport;
  await writeDashboard(report, path.resolve(output));
  process.stdout.write(`Dashboard written: ${output}\n`);
}

if (process.argv[1]?.endsWith("report-dashboard.ts")) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
