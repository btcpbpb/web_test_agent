import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listPlanFiles } from "./plan-discovery";
import type { TestPlan } from "./runner";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export interface CaseRecord {
  filePath: string;
  relativePath: string;
  plan: TestPlan;
}

export interface CaseManifestEntry {
  id: string;
  title: string;
  file: string;
  owner: string;
  priority: string;
  stability: string;
  tags: string[];
  environments: string[];
}

export interface ValidationIssue {
  file: string;
  severity: "error" | "warning";
  message: string;
}

export async function loadCaseRecords(casesDir: string): Promise<CaseRecord[]> {
  const root = path.resolve(casesDir);
  const files = listPlanFiles(root);
  const records = await Promise.all(files.sort().map(async (filePath) => {
    const plan = JSON.parse(await readFile(filePath, "utf8")) as TestPlan;
    return {
      filePath,
      relativePath: toPosix(path.relative(repositoryRoot, filePath)),
      plan
    };
  }));
  return records;
}

export function validateCase(record: CaseRecord): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { plan } = record;

  requireString(issues, record.relativePath, plan.id, "id");
  requireString(issues, record.relativePath, plan.title, "title");
  requireString(issues, record.relativePath, plan.owner, "owner");
  requireString(issues, record.relativePath, plan.priority, "priority");
  requireString(issues, record.relativePath, plan.stability, "stability");
  requireString(issues, record.relativePath, plan.baseUrl, "baseUrl");

  if (!Array.isArray(plan.tags) || plan.tags.length === 0) {
    issues.push(error(record.relativePath, "tags must be a non-empty array"));
  }
  if (!Array.isArray(plan.environments) || plan.environments.length === 0) {
    issues.push(error(record.relativePath, "environments must be a non-empty array"));
  }
  if (!Array.isArray(plan.steps) || plan.steps.length === 0) {
    issues.push(error(record.relativePath, "steps must be a non-empty array"));
  }
  if (plan.priority && !["P0", "P1", "P2", "P3"].includes(plan.priority)) {
    issues.push(error(record.relativePath, "priority must be one of P0, P1, P2, P3"));
  }
  if (plan.stability && !["stable", "quarantined", "experimental"].includes(plan.stability)) {
    issues.push(error(record.relativePath, "stability must be stable, quarantined, or experimental"));
  }
  if (!plan.createdFrom?.type) {
    issues.push(warning(record.relativePath, "createdFrom.type is recommended for traceability"));
  }

  return issues;
}

export function createManifest(records: CaseRecord[]): CaseManifestEntry[] {
  return records.map(({ plan, relativePath }) => ({
    id: plan.id,
    title: plan.title,
    file: relativePath,
    owner: plan.owner ?? "unknown",
    priority: plan.priority ?? "unknown",
    stability: plan.stability ?? "unknown",
    tags: plan.tags ?? [],
    environments: plan.environments ?? []
  }));
}

export async function writeManifest(casesDir: string, records: CaseRecord[]): Promise<string> {
  const manifestPath = path.join(path.resolve(casesDir), "manifest.json");
  await writeFile(manifestPath, `${JSON.stringify({
    version: 1,
    generatedAt: new Date().toISOString(),
    total: records.length,
    cases: createManifest(records)
  }, null, 2)}\n`, "utf8");
  return manifestPath;
}

export function filterRecords(records: CaseRecord[], filters: Record<string, string | undefined>): CaseRecord[] {
  return records.filter(({ plan }) => {
    if (filters.owner && plan.owner !== filters.owner) return false;
    if (filters.priority && plan.priority !== filters.priority) return false;
    if (filters.stability && plan.stability !== filters.stability) return false;
    if (filters.environment && !(plan.environments ?? []).includes(filters.environment)) return false;
    if (filters.tag && !(plan.tags ?? []).includes(filters.tag)) return false;
    if (filters.text) {
      const haystack = `${plan.id} ${plan.title} ${(plan.tags ?? []).join(" ")}`.toLowerCase();
      if (!haystack.includes(filters.text.toLowerCase())) return false;
    }
    return true;
  });
}

export function readOption(args: string[], name: string): string | undefined {
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function requireString(issues: ValidationIssue[], file: string, value: unknown, field: string): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.push(error(file, `${field} is required`));
  }
}

function error(file: string, message: string): ValidationIssue {
  return { file, severity: "error", message };
}

function warning(file: string, message: string): ValidationIssue {
  return { file, severity: "warning", message };
}

function toPosix(value: string): string {
  return value.replace(/\\/g, "/");
}
