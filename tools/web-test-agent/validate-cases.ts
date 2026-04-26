import { loadCaseRecords, readOption, validateCase, writeManifest } from "./case-registry";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const casesDir = readOption(args, "--cases-dir") ?? "tests/e2e/cases";
  const write = args.includes("--write-manifest");
  const records = await loadCaseRecords(casesDir);
  const issues = records.flatMap(validateCase);

  for (const issue of issues) {
    process.stdout.write(`${issue.severity.toUpperCase()} ${issue.file}: ${issue.message}\n`);
  }

  if (write) {
    const manifestPath = await writeManifest(casesDir, records);
    process.stdout.write(`Manifest written: ${manifestPath}\n`);
  }

  const errorCount = issues.filter((issue) => issue.severity === "error").length;
  process.stdout.write(`Validated ${records.length} cases, errors=${errorCount}, warnings=${issues.length - errorCount}\n`);
  process.exitCode = errorCount > 0 ? 1 : 0;
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
