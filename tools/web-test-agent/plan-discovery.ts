import { readdirSync } from "node:fs";
import path from "node:path";

export function listPlanFiles(directory: string): string[] {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }

  return entries.flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listPlanFiles(entryPath);
    if (entry.isFile() && entry.name.endsWith(".plan.json")) return [entryPath];
    return [];
  });
}
