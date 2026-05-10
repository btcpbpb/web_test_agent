import type { DraftStep, TestStep, UnresolvedIntent } from "../types";
import { unquote } from "../shared/utils";

export interface ParsedRuleStep {
  draftStep: DraftStep;
  unresolved?: UnresolvedIntent;
}

export function parseRuleStep(line: string, index: number): ParsedRuleStep {
  const normalized = line.trim();
  const recognized = recognizeStep(normalized);
  if (!recognized) {
    return {
      draftStep: {
        index,
        source: line,
        confidence: 0,
        reviewRequired: true,
        reason: "No deterministic rule matched this intent."
      },
      unresolved: {
        index,
        source: line,
        reason: "No deterministic rule matched this intent."
      }
    };
  }

  return {
    draftStep: {
      index,
      source: line,
      candidate: recognized.step,
      confidence: recognized.confidence,
      reviewRequired: recognized.confidence < 0.8,
      reason: recognized.reason
    }
  };
}

function recognizeStep(normalized: string): { step: TestStep; confidence: number; reason?: string } | undefined {
  const fill = normalized.match(/^(fill|type|input|填写|输入)\s+(.+?)\s*(=|为|:|：)\s*(.+)$/i);
  if (fill) return { step: { action: "fill", target: unquote(fill[2]), value: unquote(fill[4]) }, confidence: 0.95 };

  const chineseInput = normalized.match(/^在\s*(.+?)\s*(输入|填写)\s*(.+)$/i);
  if (chineseInput) return { step: { action: "fill", target: unquote(chineseInput[1]), value: unquote(chineseInput[3]) }, confidence: 0.9 };

  const firstLink = normalized.match(/^(open first link|打开第一个链接|打开首个链接)\s+(.+)$/i);
  if (firstLink) return { step: { action: "openFirstLink", target: unquote(firstLink[2]) }, confidence: 0.9 };

  const randomLink = normalized.match(/^(open random link|随机打开链接|随机打开)\s+(.+)$/i);
  if (randomLink) return { step: { action: "openRandomLink", target: unquote(randomLink[2]) }, confidence: 0.9 };

  const waitForLink = normalized.match(/^(wait for link|等待链接)\s+(.+)$/i);
  if (waitForLink) return { step: { action: "waitForLink", target: unquote(waitForLink[2]) }, confidence: 0.9 };

  const goto = normalized.match(/^(goto|open|visit|打开|访问|进入)\s+(.+)$/i);
  if (goto) return { step: { action: "goto", value: unquote(goto[2]) }, confidence: 0.95 };

  const click = normalized.match(/^(click|点击|点按)\s+(.+)$/i);
  if (click) return { step: { action: "click", target: unquote(click[2]) }, confidence: 0.95 };

  const select = normalized.match(/^(select|选择)\s+(.+?)\s*(=|为|:|：)\s*(.+)$/i);
  if (select) return { step: { action: "selectOption", target: unquote(select[2]), value: unquote(select[4]) }, confidence: 0.9 };

  const check = normalized.match(/^(check|勾选)\s+(.+)$/i);
  if (check) return { step: { action: "check", target: unquote(check[2]) }, confidence: 0.9 };

  const expectVisible = normalized.match(/^(expect visible|see|看到|期望可见|期望看到|检查看到|检查是否看到)\s+(.+)$/i);
  if (expectVisible) return { step: { action: "expectVisible", target: unquote(expectVisible[2]) }, confidence: 0.9 };

  const expectText = normalized.match(/^(expect text|期望文本)\s+(.+?)\s*(=|为|:|：)\s*(.+)$/i);
  if (expectText) return { step: { action: "expectText", target: unquote(expectText[2]), value: unquote(expectText[4]) }, confidence: 0.9 };

  const expectUrl = normalized.match(/^(expect url|url should contain|地址包含|期望地址包含)\s+(.+)$/i);
  if (expectUrl) return { step: { action: "expectURL", value: unquote(expectUrl[2]) }, confidence: 0.85 };

  const wait = normalized.match(/^(wait|等待)\s+(\d+)$/i);
  if (wait) return { step: { action: "wait", value: wait[2] }, confidence: 0.9 };

  if (/^(expect video playing|video playing|检查视频播放|检查播放成功)$/i.test(normalized)) {
    return { step: { action: "expectVideoPlaying" }, confidence: 0.9 };
  }

  const fuzzySee = normalized.match(/(should see|可以看到|能看到)\s+(.+)$/i);
  if (fuzzySee) {
    return {
      step: { action: "expectVisible", target: unquote(fuzzySee[2]) },
      confidence: 0.65,
      reason: "Fuzzy visible assertion matched; review target wording."
    };
  }

  return undefined;
}
