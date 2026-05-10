import path from "node:path";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { stableStringify } from "../cache-key";

export function resolveUrl(value: string, baseUrl?: string): string {
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  if (!baseUrl) {
    return value;
  }
  return new URL(value, baseUrl).toString();
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "web-test";
}

export function unquote(value: string): string {
  return value.trim().replace(/^["'`]|["'`]$/g, "");
}

export function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return !["false", "0", "no", "off"].includes(value.toLowerCase());
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function cssEscape(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`);
}

export function maskSecret(value: string | undefined, hint?: string): string | undefined {
  if (!value) return value;
  return /(password|secret|token|key)/i.test(`${hint ?? ""} ${value}`) ? "***" : value;
}

export function hashObject(value: unknown): string {
  return createHash("sha256").update(stableStringify(value)).digest("hex").slice(0, 16);
}

export function toPosix(value: string): string {
  return value.replace(/\\/g, "/");
}

export function relativeTo(rootDir: string, value: string): string {
  return toPosix(path.relative(rootDir, value));
}

export async function writeJson(filePath: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function tokenize(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9\u4e00-\u9fa5]+/).filter(Boolean);
}

export function similarity(left: string[], right: string[]): number {
  if (left.length === 0 || right.length === 0) return 0;
  const rightSet = new Set(right);
  const overlap = left.filter((token) => rightSet.has(token)).length;
  const contains = right.join(" ").includes(left.join(" ")) || left.join(" ").includes(right.join(" ")) ? 0.25 : 0;
  return overlap / Math.max(left.length, right.length) + contains;
}
