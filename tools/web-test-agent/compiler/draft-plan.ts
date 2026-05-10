import type { DraftPlan, TestPlan, TestStep } from "../types";
import { slugify } from "../shared/utils";
import { parseRuleStep } from "./rule-parser";

export interface CompileCaseOptions {
  id?: string;
  title?: string;
  baseUrl?: string;
  owner: string;
  priority: TestPlan["priority"];
  stability: TestPlan["stability"];
  tags: string[];
  environments: string[];
  input?: string;
}

export function compileDraftPlan(source: string, options: CompileCaseOptions): DraftPlan {
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const title = options.title ?? lines.find((line) => line.startsWith("#"))?.replace(/^#+\s*/, "") ?? lines[0] ?? "Web test case";
  const baseUrl = options.baseUrl ?? extractValue(lines, /^(base url|baseUrl|站点|地址)[:：]\s*(.+)$/i);
  const stepLines = lines
    .filter((line) => /^(-|\d+[.)])\s+/.test(line))
    .map((line) => line.replace(/^(-|\d+[.)])\s+/, ""));
  const candidateSteps = stepLines.length > 0 ? stepLines : splitSentences(source);
  const parsed = candidateSteps.map((line, index) => parseRuleStep(line, index + 1));
  const draftSteps = parsed.map((item) => item.draftStep);
  const unresolvedIntents = parsed.flatMap((item) => item.unresolved ? [item.unresolved] : []);
  const steps = draftSteps.flatMap((step) => step.candidate ? [step.candidate] : []);
  const reviewRequired = unresolvedIntents.length > 0 || draftSteps.some((step) => step.reviewRequired);
  const id = options.id ?? slugify(title);

  return {
    schema: "web-test-agent.draft-plan.v1",
    id,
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
    draftSteps,
    unresolvedIntents,
    candidatePlan: steps.length > 0 ? createCandidatePlan(id, title, baseUrl, steps, options) : undefined,
    reviewRequired
  };
}

export function canPromoteDraftPlan(draft: DraftPlan): boolean {
  return Boolean(draft.candidatePlan) && draft.unresolvedIntents.length === 0 && !draft.draftSteps.some((step) => step.reviewRequired);
}

export function promoteDraftPlan(draft: DraftPlan): TestPlan {
  if (!canPromoteDraftPlan(draft) || !draft.candidatePlan) {
    throw new Error("DraftPlan is not promotable: resolve unresolved intents and review low-confidence steps first.");
  }
  return draft.candidatePlan;
}

function createCandidatePlan(
  id: string,
  title: string,
  baseUrl: string | undefined,
  steps: TestStep[],
  options: CompileCaseOptions
): TestPlan {
  return {
    id,
    title,
    tags: options.tags,
    owner: options.owner,
    priority: options.priority,
    stability: options.stability,
    environments: options.environments,
    dataRequirements: ["review generated draft before promotion"],
    createdFrom: {
      type: "natural-language",
      source: options.input ?? "inline",
      createdAt: new Date().toISOString()
    },
    baseUrl,
    steps
  };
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
