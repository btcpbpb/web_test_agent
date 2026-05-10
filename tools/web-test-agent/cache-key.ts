import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { TestPlan } from "./types";

export interface CacheIdentityInput {
  plan: TestPlan;
  baseUrl?: string;
  storageState?: string;
  playwrightVersion: string;
  project?: string;
  browserProfile?: string;
}

export interface CacheIdentity {
  cacheKey: string;
  planHash: string;
  caseId: string;
  appVersion: string;
  runnerVersion: string;
  playwrightVersion: string;
  browserProfile: string;
  project: string;
  environment: string;
  authStateHash: string;
  dataSeedHash: string;
}

export const runnerVersion = "web-test-agent-cache-v2";

export function createCacheIdentity(input: CacheIdentityInput): CacheIdentity {
  const planHash = hashValue(input.plan);
  const appVersion = process.env.WEB_TEST_APP_VERSION || process.env.GITHUB_SHA || "local";
  const browserProfile = input.browserProfile || process.env.WEB_TEST_BROWSER_PROFILE || "chromium-desktop";
  const project = input.project || process.env.WEB_TEST_PROJECT || browserProfile;
  const environment = process.env.WEB_TEST_ENV || input.baseUrl || input.plan.baseUrl || "local";
  const authStateHash = input.storageState ? hashStorageState(input.storageState) : "none";
  const dataSeedHash = process.env.WEB_TEST_DATA_SEED_HASH || "none";

  const cacheKey = hashValue({
    planHash,
    appVersion,
    runnerVersion,
    playwrightVersion: input.playwrightVersion,
    browserProfile,
    project,
    environment,
    authStateHash,
    dataSeedHash
  }).slice(0, 16);

  return {
    cacheKey,
    planHash,
    caseId: input.plan.id,
    appVersion,
    runnerVersion,
    playwrightVersion: input.playwrightVersion,
    browserProfile,
    project,
    environment,
    authStateHash,
    dataSeedHash
  };
}

export function hashValue(value: unknown): string {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

export function hashString(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

export function hashStorageState(storageState: string): string {
  try {
    return hashString(readFileSync(storageState, "utf8"));
  } catch {
    return hashString(storageState);
  }
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
