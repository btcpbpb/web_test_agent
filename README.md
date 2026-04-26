# Web Test Agent

基于 TypeScript + Playwright 的 Web 测试智能体框架，用于执行 JSON `TestPlan` 用例，并维护重放缓存、用例元数据和测试报告。

## 快速开始

```sh
npm ci
npm run playwright:install
npm run webtest -- --plan tests/e2e/cases/bilibili/10-channel-music-load.plan.json
```

长期维护的正式用例位于 `tests/e2e/cases`。运行测试套时优先使用 `npm run webtest:run-cases`，它会生成聚合报告；如需直接使用 Playwright 数据驱动入口，可运行 `npm run webtest:suite` 或 `npm run test:e2e`。只有在明确需要包含独立 spec 时才使用 `npm run test:e2e:all`。

## 常用命令

- `npm run typecheck`：检查 TypeScript 类型。
- `npm run webtest -- --plan <plan.json>`：执行单个用例。
- `npm run webtest:run-cases -- --tag smoke`：按条件批量执行用例并生成聚合报告。
- `npm run webtest:compile-case -- --input <case.md>`：把结构化自然语言/Markdown 用例编译成 `TestPlan` 草案。
- `npm run webtest:check-cases`：只校验用例元数据，不重写 manifest。
- `npm run webtest:validate-cases`：校验用例并重写 `tests/e2e/cases/manifest.json`。
- `npm run webtest:query-cases -- --tag smoke`：查询匹配的用例。

## 文档

- `tools/web-test-agent/README.md`：说明 runner、缓存、CLI-first 重放、报告和用例治理。
- `tests/e2e/cases/README.md`：说明正式用例的数据结构和维护规范。
- `tools/web-test-agent/cache/README.md`：说明历史缓存目录和迁移信息。
