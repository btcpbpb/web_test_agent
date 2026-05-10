# Web Test Agent 参考

## 输入方式

可靠执行时优先使用 `--plan`。轻量 Markdown 用例可以使用 `--case`，格式示例：

```markdown
# Login happy path
Base URL: https://example.com

- goto /login
- fill Email = user@example.com
- fill Password = secret
- click Sign in
- expect visible Dashboard
```

使用 `npm run webtest:compile-case` 可以把结构化自然语言或 Markdown 用例转换成 `TestPlan` 草案，审核后再提升为正式用例。

## 重放缓存

runner 会基于规范化后的 test plan 计算稳定 hash。命中缓存后，不再重新规划路径，而是复用缓存的 plan snapshot，并优先通过 Playwright CLI 执行固定重放入口。

缓存元数据存储在 `.web-test-agent/cache/index.sqlite`，包括：

- case id 和 plan hash
- `.web-test-agent/cache/plans/` 下的 plan snapshot
- 应用版本、runner 版本、Playwright 版本、浏览器 profile、环境
- 登录态 hash 和测试数据种子 hash
- 最近结果、执行历史、耗时、artifact 路径
- 已验证的 locator 自愈历史

大规模测试套常用命令：

```bash
npm run webtest:list -- --limit 50
npm run webtest:stats
npm run webtest:gc -- --max-age-days 7 --keep-failed-days 14
```

正式测试套的用例保持为 `tests/e2e/cases/` 下的 `.plan.json` 数据文件。不要为每个用例创建一个 TypeScript spec。
批量执行默认跳过 `quarantined` 用例；需要包含时使用 `--include-quarantined` 或 `--stability quarantined`。失败重试使用 `--retries N`。
批量执行默认使用 in-process programmatic 路径以保证聚合报告稳定；需要批量执行也走 CLI 重放时加 `--cli-replay`。单用例 `webtest` 默认仍保持 CLI-first。

## 自愈策略

自愈只处理 locator 漂移。runner 按以下顺序尝试定位：

1. 当 target 明确像 selector 时，优先 CSS/XPath。
2. `data-testid`.
3. 常见交互控件的 role/name。
4. label 和 placeholder。
5. 可见文本。
6. 基于 text、aria-label、placeholder、name、id、test id 评分的 DOM 候选。

只有候选 locator 成功执行失败步骤，才会被记录为 healed。业务流程变化、数据缺失、权限问题和断言失败不会被静默自愈。

## 报告

单用例运行输出到 `test-results/web-agent/runs/<run-id>/`：

- `report.json`：结构化机器可读结果。
- `report.md`：简洁的人类可读摘要。
- `trace.zip`：可用时保存 Playwright trace。
- `plan.snapshot.json`：本次运行使用的精确 plan。
- `page-fingerprint.json`：页面结构摘要。
- `step-observations.json`：每个步骤 before/after fingerprint 的索引。
- `observations/`：每个步骤的 before/after 轻量元素 dump。

通过 `npm run webtest:run-cases` 批量执行时，会在 `test-results/web-agent/suites/<suite-run-id>/` 下生成自包含的测试套报告。suite 根目录包含 `report.md`、`report.json`、`report.html`，每条用例报告位于 `cases/` 下。

Playwright 原生 artifacts 统一放在 `test-results/playwright/` 下。

## 诊断辅助

- `npm run webtest:fingerprint-diff -- --before <old.json> --after <new.json>`：比较两次页面 fingerprint。
- `npm run webtest:apply-healing -- --plan <plan.json> --suggestions <healing-suggestions.json>`：把审核后的 locator 自愈建议写成新 plan。

## Step Observation Cache

programmatic 执行会真实执行每个动作，不会跳过步骤；同时保存每步执行前后的轻量页面观测。失败诊断时优先查看 `step-observations.json` 和失败步骤的 before/after dump，再考虑截图或 trace。

## CI

CI 中可运行：

```bash
npm run playwright:install
npm run webtest -- --plan path/to/plan.json --headed=false
```

共享环境中设置 `WEB_TEST_BASE_URL`。凭据应保存在环境变量或安全的 storage state 文件中，不要提交到用例文件。

## 原子操作

优先使用动态等待，不要写死 sleep：

- 用 `waitForLink`、`waitForURL`、`waitForResponse` 或断言代替 `wait`。
- 排序后的搜索结果使用 `openFirstLink`，只有确实需要随机时才使用 `openRandomLink`。
- 表单操作使用 `selectOption`、`check`、`uncheck`、`setRadio`、`uploadFile`、`clear`。
- 状态断言使用 `expectHidden`、`expectEnabled`、`expectDisabled`、`expectValue`、`expectCount`、`expectAttribute`、`expectTitle`。
- 需要时使用 `expectDownload`、`expectNewPage`、dialog、frame、`mockRoute`、viewport/geolocation/permissions、storage state 等浏览器能力动作。
