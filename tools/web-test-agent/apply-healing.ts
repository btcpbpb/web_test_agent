import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { readOption } from "./case-registry";
import type { TestPlan, TestStep } from "./types";

interface HealingSuggestion {
  original: string;
  replacement: string;
  strategy: string;
  score?: number;
}

interface HealingFile {
  suggestions: HealingSuggestion[];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const planPath = readOption(args, "--plan");
  const suggestionsPath = readOption(args, "--suggestions");
  if (!planPath || !suggestionsPath) {
    throw new Error("Provide --plan <plan.json> and --suggestions <healing-suggestions.json>.");
  }

  const plan = JSON.parse(await readFile(path.resolve(planPath), "utf8")) as TestPlan;
  const healingFile = JSON.parse(await readFile(path.resolve(suggestionsPath), "utf8")) as HealingFile;
  const result = applyHealing(plan, healingFile.suggestions ?? []);
  const output = readOption(args, "--output");
  const apply = args.includes("--apply");

  if (apply && !output) {
    await writeFile(path.resolve(planPath), `${JSON.stringify(result.plan, null, 2)}\n`, "utf8");
    process.stdout.write(`Plan updated in place: ${planPath}\n`);
  } else {
    const outputPath = output ?? planPath.replace(/\.plan\.json$/i, ".healed.plan.json");
    await writeFile(path.resolve(outputPath), `${JSON.stringify(result.plan, null, 2)}\n`, "utf8");
    process.stdout.write(`Plan written: ${outputPath}\n`);
  }

  process.stdout.write(`Applied ${result.applied.length} suggestions\n`);
  for (const applied of result.applied) {
    process.stdout.write(`- ${applied.original} -> ${applied.replacement} (${applied.normalized})\n`);
  }
}

function applyHealing(plan: TestPlan, suggestions: HealingSuggestion[]): { plan: TestPlan; applied: Array<HealingSuggestion & { normalized: string }> } {
  const applied: Array<HealingSuggestion & { normalized: string }> = [];
  const nextSteps = plan.steps.map((step) => {
    if (!step.target) return step;
    const suggestion = suggestions.find((item) => item.original === step.target);
    if (!suggestion) return step;
    const normalized = normalizeReplacement(suggestion.replacement);
    applied.push({ ...suggestion, normalized });
    return { ...step, target: normalized } satisfies TestStep;
  });

  return {
    plan: {
      ...plan,
      steps: nextSteps,
      metadata: {
        ...plan.metadata,
        lastHealingAppliedAt: new Date().toISOString(),
        healingAppliedCount: applied.length
      }
    },
    applied
  };
}

function normalizeReplacement(value: string): string {
  const [kind, ...rest] = value.split("=");
  const payload = rest.join("=");
  if (!payload) return value;

  if (kind === "data-testid") return `[data-testid="${escapeCssString(payload)}"]`;
  if (kind === "aria-label") return `[aria-label="${escapeCssString(payload)}"]`;
  if (kind === "placeholder") return payload;
  if (kind === "text") return payload;
  return value;
}

function escapeCssString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
