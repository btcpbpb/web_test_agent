import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { readOption } from "./case-registry";
import { canPromoteDraftPlan, compileDraftPlan, promoteDraftPlan } from "./compiler";
import type { DraftPlan, TestPlan } from "./types";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const input = readOption(args, "--input");
  const text = readOption(args, "--text");
  const source = input ? await readFile(path.resolve(input), "utf8") : text;
  if (!source) {
    throw new Error("Provide --input <case.md> or --text <natural language case>.");
  }

  const draft = compileDraftPlan(source, {
    id: readOption(args, "--id"),
    title: readOption(args, "--title"),
    baseUrl: readOption(args, "--base-url"),
    owner: readOption(args, "--owner") ?? "unassigned",
    priority: readOption(args, "--priority") as TestPlan["priority"] ?? "P2",
    stability: readOption(args, "--stability") as TestPlan["stability"] ?? "experimental",
    tags: splitCsv(readOption(args, "--tags") ?? "draft"),
    environments: splitCsv(readOption(args, "--environments") ?? "local"),
    input
  });

  const promote = args.includes("--promote") || canPromoteDraftPlan(draft);
  const outputValue: DraftPlan | TestPlan = promote ? promoteDraftPlan(draft) : draft;
  const defaultFileName = promote ? `${draft.id}.plan.json` : `${draft.id}.draft-plan.json`;
  const output = path.resolve(readOption(args, "--output") ?? path.join("test-results/web-agent/drafts", defaultFileName));
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(outputValue, null, 2)}\n`, "utf8");

  const kind = promote ? "Plan" : "DraftPlan";
  process.stdout.write(`${kind} written: ${toPosix(path.relative(process.cwd(), output))}\n`);
  if (!promote) {
    process.stdout.write(`Draft requires review: unresolved=${draft.unresolvedIntents.length}, lowConfidence=${draft.draftSteps.filter((step) => step.reviewRequired).length}\n`);
  }
}

function splitCsv(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function toPosix(value: string): string {
  return value.replace(/\\/g, "/");
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
