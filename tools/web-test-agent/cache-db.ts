import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { CacheIdentity } from "./cache-key";

export interface CacheEntry {
  cacheKey: string;
  caseId: string;
  planHash: string;
  title: string;
  specPath: string;
  planJson: string;
  baseUrl?: string;
  environment: string;
  appVersion: string;
  runnerVersion: string;
  playwrightVersion: string;
  browserProfile: string;
  project: string;
  authStateHash: string;
  dataSeedHash: string;
  lastStatus?: string;
  lastRunAt?: string;
  lastDurationMs?: number;
  failureClass?: string;
  artifactPath?: string;
  successfulRuns: number;
  failedRuns: number;
  healedLocatorsJson: string;
}

export interface CacheEntryUpdate {
  identity: CacheIdentity;
  title: string;
  planJson: string;
  specPath: string;
  baseUrl?: string;
  status: string;
  durationMs: number;
  failureClass: string;
  artifactPath: string;
  healedLocatorsJson: string;
}

export interface RunHistoryInsert {
  cacheKey: string;
  caseId: string;
  status: string;
  classification: string;
  engine: string;
  startedAt: string;
  durationMs: number;
  artifactPath: string;
  cliReplayJson?: string;
  error?: string;
}

export interface GcOptions {
  maxAgeDays: number;
  keepFailedDays: number;
  dryRun?: boolean;
}

export interface GcResult {
  removedRuns: number;
  removedArtifactDirs: number;
  freedBytes: number;
}

export class WebTestCache {
  readonly cacheRoot: string;
  readonly dbPath: string;
  readonly specsRoot: string;
  readonly plansRoot: string;
  readonly snapshotsRoot: string;
  readonly observationsRoot: string;
  readonly artifactsRoot: string;

  private readonly db: DatabaseSync;

  constructor(rootDir: string) {
    this.cacheRoot = path.join(rootDir, ".web-test-agent/cache");
    this.dbPath = path.join(this.cacheRoot, "index.sqlite");
    this.specsRoot = path.join(this.cacheRoot, "specs");
    this.plansRoot = path.join(this.cacheRoot, "plans");
    this.snapshotsRoot = path.join(this.cacheRoot, "snapshots");
    this.observationsRoot = path.join(this.cacheRoot, "observations");
    this.artifactsRoot = path.join(this.cacheRoot, "artifacts");
    mkdirSync(this.cacheRoot, { recursive: true });
    this.db = new DatabaseSync(this.dbPath);
    this.migrate();
  }

  async ensureDirectories(): Promise<void> {
    await Promise.all([
      mkdir(this.cacheRoot, { recursive: true }),
      mkdir(this.specsRoot, { recursive: true }),
      mkdir(this.plansRoot, { recursive: true }),
      mkdir(this.snapshotsRoot, { recursive: true }),
      mkdir(this.observationsRoot, { recursive: true }),
      mkdir(this.artifactsRoot, { recursive: true })
    ]);
  }

  close(): void {
    this.db.close();
  }

  specPath(caseId: string, cacheKey: string): string {
    return path.join(this.specsRoot, caseId, `${cacheKey}.spec.ts`);
  }

  planPath(caseId: string, cacheKey: string): string {
    return path.join(this.plansRoot, caseId, `${cacheKey}.plan.json`);
  }

  observationPath(caseId: string, cacheKey: string): string {
    return path.join(this.observationsRoot, caseId, cacheKey);
  }

  getEntry(cacheKey: string): CacheEntry | undefined {
    return this.db.prepare(`${cacheEntrySelect()} WHERE cache_key = ?`).get(cacheKey) as CacheEntry | undefined;
  }

  upsertEntry(update: CacheEntryUpdate): void {
    const existing = this.getEntry(update.identity.cacheKey);
    const successfulRuns = (existing?.successfulRuns ?? 0) + (update.status === "failed" ? 0 : 1);
    const failedRuns = (existing?.failedRuns ?? 0) + (update.status === "failed" ? 1 : 0);

    this.db.prepare(`
      INSERT INTO cache_entries (
        cache_key, case_id, plan_hash, title, spec_path, plan_json, base_url,
        environment, app_version, runner_version, playwright_version, browser_profile, project,
        auth_state_hash, data_seed_hash, last_status, last_run_at, last_duration_ms,
        failure_class, artifact_path, successful_runs, failed_runs, healed_locators_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(cache_key) DO UPDATE SET
        title = excluded.title,
        spec_path = excluded.spec_path,
        plan_json = excluded.plan_json,
        base_url = excluded.base_url,
        last_status = excluded.last_status,
        last_run_at = excluded.last_run_at,
        last_duration_ms = excluded.last_duration_ms,
        failure_class = excluded.failure_class,
        artifact_path = excluded.artifact_path,
        successful_runs = excluded.successful_runs,
        failed_runs = excluded.failed_runs,
        healed_locators_json = excluded.healed_locators_json
    `).run(
      update.identity.cacheKey,
      update.identity.caseId,
      update.identity.planHash,
      update.title,
      update.specPath,
      update.planJson,
      update.baseUrl ?? null,
      update.identity.environment,
      update.identity.appVersion,
      update.identity.runnerVersion,
      update.identity.playwrightVersion,
      update.identity.browserProfile,
      update.identity.project,
      update.identity.authStateHash,
      update.identity.dataSeedHash,
      update.status,
      new Date().toISOString(),
      update.durationMs,
      update.failureClass,
      update.artifactPath,
      successfulRuns,
      failedRuns,
      update.healedLocatorsJson
    );
  }

  insertRun(run: RunHistoryInsert): void {
    this.db.prepare(`
      INSERT INTO run_history (
        cache_key, case_id, status, classification, engine, started_at,
        duration_ms, artifact_path, cli_replay_json, error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      run.cacheKey,
      run.caseId,
      run.status,
      run.classification,
      run.engine,
      run.startedAt,
      run.durationMs,
      run.artifactPath,
      run.cliReplayJson ?? null,
      run.error ?? null
    );
  }

  listEntries(limit: number): CacheEntry[] {
    return this.db.prepare(`
      ${cacheEntrySelect()}
      ORDER BY COALESCE(last_run_at, '') DESC
      LIMIT ?
    `).all(limit) as unknown as CacheEntry[];
  }

  stats(): Record<string, unknown> {
    const totals = this.db.prepare(`
      SELECT
        COUNT(*) AS cases,
        COALESCE(SUM(successful_runs), 0) AS successfulRuns,
        COALESCE(SUM(failed_runs), 0) AS failedRuns
      FROM cache_entries
    `).get() as Record<string, number>;

    const recent = this.db.prepare(`
      SELECT status, COUNT(*) AS count
      FROM run_history
      WHERE started_at >= datetime('now', '-7 days')
      GROUP BY status
    `).all() as Array<Record<string, unknown>>;

    const flaky = this.db.prepare(`
      SELECT case_id AS caseId, title, successful_runs AS successfulRuns, failed_runs AS failedRuns
      FROM cache_entries
      WHERE successful_runs > 0 AND failed_runs > 0
      ORDER BY failed_runs DESC, successful_runs DESC
      LIMIT 10
    `).all() as Array<Record<string, unknown>>;

    return { ...totals, recent7Days: recent, flaky };
  }

  async gc(options: GcOptions): Promise<GcResult> {
    const passedCutoff = cutoffDate(options.maxAgeDays);
    const failedCutoff = cutoffDate(options.keepFailedDays);
    const staleRuns = this.db.prepare(`
      SELECT id, status, artifact_path AS artifactPath
      FROM run_history
      WHERE (status = 'failed' AND started_at < ?)
         OR (status != 'failed' AND started_at < ?)
    `).all(failedCutoff, passedCutoff) as Array<{ id: number; status: string; artifactPath?: string }>;

    let freedBytes = 0;
    let removedArtifactDirs = 0;
    for (const run of staleRuns) {
      if (!run.artifactPath) continue;
      const artifactPath = path.resolve(run.artifactPath);
      freedBytes += await directorySize(artifactPath);
      if (!options.dryRun) {
        await rm(artifactPath, { recursive: true, force: true });
      }
      removedArtifactDirs += 1;
    }

    if (!options.dryRun && staleRuns.length > 0) {
      const ids = staleRuns.map((run) => run.id);
      const placeholders = ids.map(() => "?").join(",");
      this.db.prepare(`DELETE FROM run_history WHERE id IN (${placeholders})`).run(...ids);
    }

    return {
      removedRuns: staleRuns.length,
      removedArtifactDirs,
      freedBytes
    };
  }

  private migrate(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS cache_entries (
        cache_key TEXT PRIMARY KEY,
        case_id TEXT NOT NULL,
        plan_hash TEXT NOT NULL,
        title TEXT NOT NULL,
        spec_path TEXT NOT NULL,
        plan_json TEXT NOT NULL,
        base_url TEXT,
        environment TEXT NOT NULL,
        app_version TEXT NOT NULL,
        runner_version TEXT NOT NULL,
        playwright_version TEXT NOT NULL,
        browser_profile TEXT NOT NULL,
        project TEXT NOT NULL DEFAULT 'chromium-desktop',
        auth_state_hash TEXT NOT NULL,
        data_seed_hash TEXT NOT NULL,
        last_status TEXT,
        last_run_at TEXT,
        last_duration_ms INTEGER,
        failure_class TEXT,
        artifact_path TEXT,
        successful_runs INTEGER NOT NULL DEFAULT 0,
        failed_runs INTEGER NOT NULL DEFAULT 0,
        healed_locators_json TEXT NOT NULL DEFAULT '[]'
      );

      CREATE INDEX IF NOT EXISTS idx_cache_entries_case_id ON cache_entries(case_id);
      CREATE INDEX IF NOT EXISTS idx_cache_entries_last_run_at ON cache_entries(last_run_at);

      CREATE TABLE IF NOT EXISTS run_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cache_key TEXT NOT NULL,
        case_id TEXT NOT NULL,
        status TEXT NOT NULL,
        classification TEXT NOT NULL,
        engine TEXT NOT NULL,
        started_at TEXT NOT NULL,
        duration_ms INTEGER NOT NULL,
        artifact_path TEXT NOT NULL,
        cli_replay_json TEXT,
        error TEXT,
        FOREIGN KEY(cache_key) REFERENCES cache_entries(cache_key)
      );

      CREATE INDEX IF NOT EXISTS idx_run_history_cache_key ON run_history(cache_key);
      CREATE INDEX IF NOT EXISTS idx_run_history_started_at ON run_history(started_at);
    `);
    addColumnIfMissing(this.db, "cache_entries", "project", "TEXT NOT NULL DEFAULT 'chromium-desktop'");
  }
}

function cutoffDate(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString();
}

function cacheEntrySelect(): string {
  return `
    SELECT
      cache_key AS cacheKey,
      case_id AS caseId,
      plan_hash AS planHash,
      title,
      spec_path AS specPath,
      plan_json AS planJson,
      base_url AS baseUrl,
      environment,
      app_version AS appVersion,
      runner_version AS runnerVersion,
      playwright_version AS playwrightVersion,
      browser_profile AS browserProfile,
      project,
      auth_state_hash AS authStateHash,
      data_seed_hash AS dataSeedHash,
      last_status AS lastStatus,
      last_run_at AS lastRunAt,
      last_duration_ms AS lastDurationMs,
      failure_class AS failureClass,
      artifact_path AS artifactPath,
      successful_runs AS successfulRuns,
      failed_runs AS failedRuns,
      healed_locators_json AS healedLocatorsJson
    FROM cache_entries
  `;
}

function addColumnIfMissing(db: DatabaseSync, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((entry) => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function directorySize(targetPath: string): Promise<number> {
  try {
    const info = await stat(targetPath);
    if (!info.isDirectory()) return info.size;
  } catch {
    return 0;
  }

  const entries = await readdir(targetPath, { withFileTypes: true }).catch(() => []);
  const sizes = await Promise.all(entries.map((entry) => directorySize(path.join(targetPath, entry.name))));
  return sizes.reduce((sum, size) => sum + size, 0);
}
