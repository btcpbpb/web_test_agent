import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { readOption } from "./case-registry";
import type { TestPlan, TestStep } from "./runner";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const input = readOption(args, "--input");
  const text = readOption(args, "--text");
  const source = input ? await readFile(path.resolve(input), "utf8") : text;
  if (!source) {
    throw new Error("Provide --input <case.md> or --text <natural language case>.");
  }

  const plan = compileCase(source, {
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

  const output = path.resolve(readOption(args, "--output") ?? path.join("test-results/web-agent/drafts", `${plan.id}.plan.json`));
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
  process.stdout.write(`Plan written: ${toPosix(path.relative(process.cwd(), output))}\n`);
}

function compileCase(source: string, options: {
  id?: string;
  title?: string;
  baseUrl?: string;
  owner: string;
  priority: TestPlan["priority"];
  stability: TestPlan["stability"];
  tags: string[];
  environments: string[];
  input?: string;
}): TestPlan {
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const title = options.title ?? lines.find((line) => line.startsWith("#"))?.replace(/^#+\s*/, "") ?? lines[0] ?? "Web test case";
  const baseUrl = options.baseUrl ?? extractValue(lines, /^(base url|baseUrl|站点|地址)[:：]\s*(.+)$/i);
  const stepLines = lines
    .filter((line) => /^(-|\d+[.)])\s+/.test(line))
    .map((line) => line.replace(/^(-|\d+[.)])\s+/, ""));
  const candidateSteps = stepLines.length > 0 ? stepLines : splitSentences(source);
  const steps = candidateSteps.map(parseStep).filter((step): step is TestStep => Boolean(step));

  if (steps.length === 0) {
    throw new Error("No executable steps were recognized. Use structured lines like '- goto /login' or '- 点击 登录'.");
  }

  return {
    id: options.id ?? slugify(title),
    title,
    tags: options.tags,
    owner: options.owner,
    priority: options.priority,
    stability: options.stability,
    environments: options.environments,
    dataRequirements: ["review generated draft before promotion"],
    createdFrom: {
      type: "natural-language",
      source: options.input ?? source.slice(0, 500),
      createdAt: new Date().toISOString()
    },
    baseUrl,
    steps
  };
}

function parseStep(line: string): TestStep | undefined {
  const normalized = line.trim();
  const fill = normalized.match(/^(fill|type|input|填写|输入)\s+(.+?)\s*(=|为|:|：)\s*(.+)$/i);
  if (fill) return { action: "fill", target: unquote(fill[2]), value: unquote(fill[4]) };

  const chineseInput = normalized.match(/^在\s*(.+?)\s*(输入|填写)\s*(.+)$/i);
  if (chineseInput) return { action: "fill", target: unquote(chineseInput[1]), value: unquote(chineseInput[3]) };

  const firstLink = normalized.match(/^(open first link|打开第一个链接|打开首个链接)\s+(.+)$/i);
  if (firstLink) return { action: "openFirstLink", target: unquote(firstLink[2]) };

  const randomLink = normalized.match(/^(open random link|随机打开链接|随机打开)\s+(.+)$/i);
  if (randomLink) return { action: "openRandomLink", target: unquote(randomLink[2]) };

  const waitForLink = normalized.match(/^(wait for link|等待链接)\s+(.+)$/i);
  if (waitForLink) return { action: "waitForLink", target: unquote(waitForLink[2]) };

  const goto = normalized.match(/^(goto|open|visit|打开|访问|进入)\s+(.+)$/i);
  if (goto) return { action: "goto", value: unquote(goto[2]) };

  const click = normalized.match(/^(click|点击|点按)\s+(.+)$/i);
  if (click) return { action: "click", target: unquote(click[2]) };

  const select = normalized.match(/^(select|选择)\s+(.+?)\s*(=|为|:|：)\s*(.+)$/i);
  if (select) return { action: "selectOption", target: unquote(select[2]), value: unquote(select[4]) };

  const check = normalized.match(/^(check|勾选)\s+(.+)$/i);
  if (check) return { action: "check", target: unquote(check[2]) };

  const expectVisible = normalized.match(/^(expect visible|see|看到|期望可见|期望看到|检查看到|检查是否看到)\s+(.+)$/i);
  if (expectVisible) return { action: "expectVisible", target: unquote(expectVisible[2]) };

  const expectUrl = normalized.match(/^(expect url|url should contain|地址包含|期望地址包含)\s+(.+)$/i);
  if (expectUrl) return { action: "expectURL", value: unquote(expectUrl[2]) };

  if (/^(expect video playing|video playing|检查视频播放|检查播放成功)$/i.test(normalized)) {
    return { action: "expectVideoPlaying" };
  }

  return undefined;
}

function extractValue(lines: string[], pattern: RegExp): string | undefined {
  for (const line of lines) {
    const match = line.match(pattern);
    if (match) return match[2]?.trim();
  }
  return undefined;
}

function splitSentences(value: string): string[] {
  return value.split(/[。；;\n]/).map((line) => line.trim()).filter(Boolean);
}

function splitCsv(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function slugify(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "web-test";
}

function unquote(value: string): string {
  return value.trim().replace(/^["'`]|["'`]$/g, "");
}

function toPosix(value: string): string {
  return value.replace(/\\/g, "/");
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
