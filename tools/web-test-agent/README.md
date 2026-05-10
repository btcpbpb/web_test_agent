# Web Test Agent

这个模块把结构化自然语言或 JSON `TestPlan` 转成 Playwright 执行，支持 Agent 观测规划、重放缓存、locator 自愈、单用例报告、测试套聚合报告和 HTML dashboard。

当前架构分为 Agent + CLI + Test Framework 三层。`runner.ts` 是 facade，命中重放缓存时，会通过固定入口 `tests/e2e/web-agent.replay.spec.ts` 和缓存的 plan snapshot 执行 `playwright test`，并关闭自愈。如果固定路径重放失败，才回退到 programmatic runner，收集步骤级诊断并尝试 locator 自愈。

## 安装

```bash
npm install
npm run playwright:install
```

## 运行 Markdown 用例

```bash
npm run webtest -- --case tools/web-test-agent/examples/login.case.md --base-url https://example.com
```

## 编译自然语言用例

使用编译器把结构化自然语言或 Markdown 用例转换成可审查的 `DraftPlan`。规则能识别的步骤会变成候选 `TestStep`，无法识别的步骤进入 `unresolvedIntents`，低置信度步骤会标记 `reviewRequired=true`：

```bash
npm run webtest:compile-case -- --input tools/web-test-agent/examples/natural-language-github.case.md --output test-results/web-agent/drafts/github.plan.json --owner qa-platform --priority P1 --tags github,search,smoke --environments public-web
```

编译器是确定性且保守的。它识别 `goto`、`click`、`fill`、`expect visible`、`wait for link`、`open first link`、`检查播放成功` 等结构化步骤。生成的 plan 应先审查，再提升到 `tests/e2e/cases/`。

只有 draft 可提升时，或显式使用 `--promote` 且验证通过后，才应输出正式 `TestPlan`：

```bash
npm run webtest:compile-case -- --input tools/web-test-agent/examples/natural-language-github.case.md --promote --output tests/e2e/cases/github.plan.json
```

## Agent Dry Run

Agent 入口支持 observe-plan-act-verify-promote 流程。dry-run 只输出 `Observation`、`DraftPlan` 和决策，不执行真实测试动作：

```bash
npm run webtest:agent-run -- --case tools/web-test-agent/examples/login.case.md --base-url https://example.com --dry-run
npm run webtest:agent-run -- --plan tests/e2e/cases/example.plan.json --dry-run
```

## 运行 JSON Plan

```bash
npm run webtest -- --plan path/to/plan.json
```

## 支持的原子操作

导航和等待：

- `goto`, `wait`, `waitForURL`, `waitForLink`, `waitForResponse`, `expectResponse`
- `openFirstLink`, `openRandomLink`

表单和输入：

- `fill`, `clear`, `press`, `keyboardShortcut`, `focus`, `blur`
- `selectOption`, `check`, `uncheck`, `setRadio`, `uploadFile`

鼠标和布局：

- `click`, `doubleClick`, `rightClick`, `hover`, `dragAndDrop`
- `scrollTo`, `scrollIntoView`, `scrollUntilVisible`

断言：

- `expectVisible`, `expectHidden`, `expectText`, `expectURL`, `expectTitle`
- `expectEnabled`, `expectDisabled`, `expectValue`, `expectCount`, `expectAttribute`
- `expectDownload`, `expectNewPage`, `expectScreenshot`, `expectToast`, `expectVideoPlaying`

浏览器能力：

- `expectDialog`, `acceptDialog`, `dismissDialog`
- `frameClick`, `frameFill`, `frameExpectVisible`
- `mockRoute`, `setViewport`, `setGeolocation`, `setPermissions`, `saveStorageState`

大多数 action 使用 `target` 表示 locator，使用 `value` 表示输入或期望值。部分 action 会使用 `source`、`attribute`、`path`、`status`、`width`、`height`、`latitude`、`longitude`、`files`、`permissions` 等额外字段。

## 登录态

需要登录态的测试优先使用 Playwright storage state：

```bash
npm run webtest -- --plan path/to/plan.json --storage-state .auth/user.json
```

不要提交 `.auth/`。CI 凭据应存放在 CI 的 secret store 中。

## 测试数据

尽量让测试数据确定。可以使用固定账号、固定记录或 API setup 脚本。除非用例明确允许随机结果，否则不要依赖不可控的生产式随机状态。

## 报告

单用例运行输出到 `test-results/web-agent/runs/<run-id>/`：

- `report.md`：给人看的摘要。
- `report.json`：给智能体和 CI 使用的结构化结果。
- `trace.zip`：可用于 Playwright trace viewer。
- `failure.png` 和 `page-summary.json`：失败时产出。
- `plan.snapshot.json`：本次运行使用的精确 plan。
- `page-fingerprint.json`：programmatic 路径采集的页面结构摘要。
- `step-observations.json`：每个步骤 before/after fingerprint 的索引。
- `observations/step-*-before.json` 和 `observations/step-*-after.json`：每步执行前后的轻量元素摘要。

批量运行会生成一个自包含的 suite 目录：`test-results/web-agent/suites/<suite-run-id>/`。

- `report.md`：测试套摘要。
- `report.json`：机器可读测试套结果。
- `report.html`：可视化 dashboard。
- `cases/<case-run-id>/`：每条用例自己的报告、plan snapshot 和失败 artifacts。

Playwright 原生 artifacts 单独放在 `test-results/playwright/`：

- `artifacts/`：直接 Playwright 执行产生的截图、视频、trace。
- `html-report/`：Playwright HTML 报告。
- `results.json`：Playwright JSON reporter 输出。

## 大规模正式测试套

对于 1000+ 长期维护用例，不要为每条用例生成一个 TypeScript spec。正式用例作为数据保存在 `tests/e2e/cases/**/*.plan.json`，并通过固定入口执行：

```bash
npm run webtest:suite
```

需要智能体管理批量执行和聚合报告时，优先使用：

```bash
npm run webtest:run-cases -- --tag smoke
npm run webtest:run-cases -- --owner qa-media --headed=true
npm run webtest:run-cases -- --stability stable
npm run webtest:run-cases -- --tag smoke --retries 1
npm run webtest:run-cases -- --tag smoke --workers 4 --project chromium-desktop
npm run webtest:run-cases -- --tag smoke --browser-profile chromium-mobile
npm run webtest:run-cases -- --include-quarantined
npm run webtest:run-cases -- --tag smoke --cli-replay
```

默认情况下，`webtest:run-cases` 会跳过 `stability=quarantined` 的用例。需要包含隔离用例时使用 `--include-quarantined`，或显式指定 `--stability quarantined`。
批量执行默认使用 in-process programmatic 路径以保证聚合报告稳定；如需在批量执行中也优先使用 Playwright CLI 重放，可加 `--cli-replay`。单用例 `npm run webtest` 默认仍然是 CLI-first。

suite loader 会在运行时从 JSON plan 创建 Playwright 测试，TypeScript 文件保持少量且稳定：

```text
tests/e2e/web-agent.replay.spec.ts   # single-case cache replay
tests/e2e/web-agent.suite.spec.ts    # formal suite loader
tests/e2e/cases/**/*.plan.json       # promoted test cases
```

正式提升的 plan 应包含治理元数据：

```json
{
  "id": "media.bilibili.popular.playback",
  "title": "Bilibili popular video playback",
  "tags": ["bilibili", "media", "playback", "smoke"],
  "owner": "qa-media",
  "priority": "P1",
  "stability": "stable",
  "environments": ["public-web"],
  "dataRequirements": ["anonymous public access"],
  "createdFrom": {
    "type": "natural-language",
    "source": "original user case"
  },
  "steps": []
}
```

用例治理命令：

```bash
npm run webtest:validate-cases
npm run webtest:query-cases -- --tag smoke
npm run webtest:query-cases -- --owner qa-media --priority P1
npm run webtest:query-cases -- --stability quarantined
```

`npm run webtest:validate-cases` 会刷新 `tests/e2e/cases/manifest.json`。

## 缓存和自愈

可扩展的重放缓存位于 `.web-test-agent/cache/`：

- `index.sqlite`：元数据、执行历史、失效字段、flaky 统计。
- `plans/<case-id>/<cache-key>.plan.json`：缓存的精确 plan snapshot。
- `observations/<case-id>/<cache-key>/`：每个步骤的 before/after 观测缓存。
- `artifacts/`：预留给提升后的缓存 artifacts。

cache key 包含规范化 plan、应用版本、runner 版本、Playwright 版本、浏览器 profile、环境、登录态 hash 和数据种子 hash。需要时设置：

```bash
WEB_TEST_APP_VERSION=git-sha
WEB_TEST_ENV=staging
WEB_TEST_BROWSER_PROFILE=chromium-desktop
WEB_TEST_PROJECT=chromium-desktop
WEB_TEST_DATA_SEED_HASH=seed-v1
```

命中 cache 表示相同测试身份已有缓存 plan snapshot，因此 runner 会先通过 `tests/e2e/web-agent.replay.spec.ts` 使用 `playwright test` CLI 重放。

缓存管理：

```bash
npm run webtest:list -- --limit 50
npm run webtest:stats
npm run webtest:gc -- --dry-run
npm run webtest:gc -- --max-age-days 7 --keep-failed-days 14
```

自愈只修复 locator 漂移。如果页面流程、权限、数据或断言语义变化，测试仍会失败并报告 `failureClass`、`repairSuggestion` 和可能的 `healedLocator`。

失败分类包括 `locator_drift`、`navigation_drift`、`assertion_mismatch`、`data_missing`、`permission_blocked`、`network_error`、`environment_error`、`semantic_change` 和 `unknown`。流程变化、断言语义变化只生成 repair suggestion，不会自动修改正式用例。

## 架构文档

- `docs/architecture.md`：Agent + CLI + Test Framework 三层架构。
- `docs/agent-flow.md`：observe-plan-act-verify-promote 流程。

## Step Observation Cache

programmatic 执行不会跳过动作，但会为每个步骤保存轻量观测：

```text
step index
action
target
status
durationMs
before fingerprint hash
after fingerprint hash
before/after element dump path
```

这些观测用于：

- 对比某一步前后页面结构变化。
- 快速定位失败步骤的 UI 变化。
- 给后续 locator 自愈和报告摘要提供小上下文。
- 避免把完整 DOM 或 trace 直接喂给模型。

## 诊断和修复辅助工具

比较两次页面结构 fingerprint：

```bash
npm run webtest:fingerprint-diff -- --before old/page-fingerprint.json --after new/page-fingerprint.json
```

应用已审核的 locator 自愈建议：

```bash
npm run webtest:apply-healing -- --plan tests/e2e/cases/foo.plan.json --suggestions test-results/.../healing-suggestions.json --output tests/e2e/cases/foo.healed.plan.json
```

确认无误后可以加 `--apply` 原地更新 plan。
