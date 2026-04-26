import { createManifest, filterRecords, loadCaseRecords, readOption } from "./case-registry";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const casesDir = readOption(args, "--cases-dir") ?? "tests/e2e/cases";
  const records = await loadCaseRecords(casesDir);
  const filtered = filterRecords(records, {
    owner: readOption(args, "--owner"),
    priority: readOption(args, "--priority"),
    stability: readOption(args, "--stability"),
    environment: readOption(args, "--environment"),
    tag: readOption(args, "--tag"),
    text: readOption(args, "--text")
  });

  if (args.includes("--json")) {
    process.stdout.write(`${JSON.stringify(createManifest(filtered), null, 2)}\n`);
    return;
  }

  for (const entry of createManifest(filtered)) {
    process.stdout.write([
      entry.id,
      entry.priority,
      entry.stability,
      entry.owner,
      entry.tags.join(","),
      entry.file
    ].join("\t") + "\n");
  }
  process.stdout.write(`Total: ${filtered.length}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
