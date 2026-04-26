import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebTestCache } from "./cache-db";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function main(): Promise<void> {
  const [command = "stats", ...args] = process.argv.slice(2);
  const cache = new WebTestCache(rootDir);
  await cache.ensureDirectories();

  try {
    if (command === "list") {
      const limit = Number(readOption(args, "--limit") ?? 50);
      const rows = cache.listEntries(limit);
      for (const row of rows) {
        process.stdout.write([
          row.caseId,
          row.lastStatus ?? "unknown",
          `${row.successfulRuns}/${row.failedRuns}`,
          row.lastRunAt ?? "never",
          row.specPath
        ].join("\t") + "\n");
      }
      return;
    }

    if (command === "gc") {
      const result = await cache.gc({
        maxAgeDays: Number(readOption(args, "--max-age-days") ?? 7),
        keepFailedDays: Number(readOption(args, "--keep-failed-days") ?? 14),
        dryRun: args.includes("--dry-run")
      });
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      return;
    }

    if (command === "stats") {
      process.stdout.write(`${JSON.stringify(cache.stats(), null, 2)}\n`);
      return;
    }

    throw new Error(`Unknown cache command: ${command}`);
  } finally {
    cache.close();
  }
}

function readOption(args: string[], name: string): string | undefined {
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
