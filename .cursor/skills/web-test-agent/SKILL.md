---
name: web-test-agent
description: 使用 Playwright 从自然语言或 TestPlan 执行 Web UI 测试，支持重放缓存、locator 自愈和紧凑测试报告。用户要求生成、运行、诊断、汇总浏览器 Web 测试时使用。
---

# Web Test Agent

## 工作流

1. 当用户输入是自然语言或不够结构化时，先整理成紧凑的 `TestPlan` JSON。
2. 优先运行 `npm run webtest -- --plan <plan.json>` 或 `npm run webtest -- --case <case.md>`。
3. 命中重放缓存时，runner 会先通过 `tests/e2e/web-agent.replay.spec.ts` 使用 `playwright test` CLI 执行，并关闭自愈。
4. 只有 CLI 重放失败时，才进入 programmatic 诊断和 locator 自愈。
5. 失败时先读 `report.json`，只有必要时再看截图、trace 或 page summary。
6. 汇总结果时说明 cache 命中、执行引擎、是否发生自愈，以及未解决的失败。

## 大规模测试套

正式回归用例存放在 `tests/e2e/cases/` 下，保持为 `.plan.json` 数据文件。不要为每个用例生成一个 TypeScript spec。批量执行优先使用 `npm run webtest:run-cases`，需要直接走 Playwright 数据驱动入口时使用 `npm run webtest:suite`。

## TestPlan 结构

```json
{
  "id": "login-happy-path",
  "title": "Login succeeds with valid credentials",
  "baseUrl": "https://example.com",
  "steps": [
    { "action": "goto", "value": "/login" },
    { "action": "fill", "target": "Email", "value": "user@example.com" },
    { "action": "fill", "target": "Password", "value": "secret" },
    { "action": "click", "target": "Sign in" },
    { "action": "expectVisible", "target": "Dashboard" }
  ]
}
```

## Token 节省规则

- 通过的测试：只读 `report.md` 即可。
- 失败的测试：先读 `report.json`，再决定是否打开 artifacts。
- locator 失败：先看 runner 的 `healing` 信息，再考虑截图。
- trace 是最后手段，优先使用摘要、错误栈和 page summary。

## 失败分类

最终回复中使用这些分类：

- `passed`：所有步骤完成。
- `healed`：一个或多个 locator 已修复并验证通过。
- `locator-drift`：没有找到可用 locator 候选。
- `assertion-failed`：期望的 UI 状态没有出现。
- `environment-failed`：导航、网络、认证或浏览器环境失败。

## 参考

- 缓存、自愈、报告、原子操作细节见 [reference.md](reference.md)。
