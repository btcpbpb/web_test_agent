import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { readOption } from "./case-registry";

interface PageFingerprint {
  url?: string;
  title?: string;
  hash?: string;
  headings?: string[];
  interactive?: Array<{
    tag?: string;
    role?: string;
    text?: string;
    ariaLabel?: string;
    testId?: string;
    placeholder?: string;
    name?: string;
    href?: string;
  }>;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const beforePath = readOption(args, "--before");
  const afterPath = readOption(args, "--after");
  if (!beforePath || !afterPath) {
    throw new Error("Provide --before <page-fingerprint.json> and --after <page-fingerprint.json>.");
  }

  const before = JSON.parse(await readFile(path.resolve(beforePath), "utf8")) as PageFingerprint;
  const after = JSON.parse(await readFile(path.resolve(afterPath), "utf8")) as PageFingerprint;
  const diff = diffFingerprints(before, after);
  const output = readOption(args, "--output");

  const rendered = `${JSON.stringify(diff, null, 2)}\n`;
  if (output) {
    await writeFile(path.resolve(output), rendered, "utf8");
    process.stdout.write(`Fingerprint diff written: ${output}\n`);
  } else {
    process.stdout.write(rendered);
  }

  process.exitCode = diff.sameHash ? 0 : 2;
}

function diffFingerprints(before: PageFingerprint, after: PageFingerprint): Record<string, unknown> {
  const beforeSignals = signalSet(before);
  const afterSignals = signalSet(after);
  const removed = [...beforeSignals].filter((signal) => !afterSignals.has(signal)).sort();
  const added = [...afterSignals].filter((signal) => !beforeSignals.has(signal)).sort();

  return {
    sameHash: before.hash === after.hash,
    before: {
      url: before.url,
      title: before.title,
      hash: before.hash,
      interactiveCount: before.interactive?.length ?? 0
    },
    after: {
      url: after.url,
      title: after.title,
      hash: after.hash,
      interactiveCount: after.interactive?.length ?? 0
    },
    headings: {
      removed: difference(before.headings ?? [], after.headings ?? []),
      added: difference(after.headings ?? [], before.headings ?? [])
    },
    signals: {
      removed: removed.slice(0, 50),
      added: added.slice(0, 50)
    }
  };
}

function signalSet(fingerprint: PageFingerprint): Set<string> {
  const signals = new Set<string>();
  for (const item of fingerprint.interactive ?? []) {
    for (const value of [item.testId, item.ariaLabel, item.placeholder, item.name, item.text, item.href]) {
      const normalized = normalize(value);
      if (normalized) signals.add(`${item.tag ?? "element"}:${normalized}`);
    }
  }
  return signals;
}

function difference(left: string[], right: string[]): string[] {
  const rightSet = new Set(right.map(normalize));
  return left.filter((value) => !rightSet.has(normalize(value))).slice(0, 50);
}

function normalize(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
