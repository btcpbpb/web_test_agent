# Web Agent 用例库

正式提升、长期维护的 `.plan.json` 用例放在这里。

大规模测试套应把测试保持为数据：

```text
tests/e2e/cases/
  checkout/happy-path.plan.json
  checkout/coupon.plan.json
  media/bilibili-playback.plan.json
```

可以通过固定的数据驱动入口运行：

```bash
npx playwright test tests/e2e/web-agent.suite.spec.ts
```

这样可以避免为每个用例创建一个 TypeScript spec 文件。

正式用例需要包含治理字段：

- `tags`：业务域和执行分组，例如 `smoke`、`playback`、`channel`。
- `owner`：负责团队或负责人。
- `priority`：`P0`、`P1`、`P2` 或 `P3`。
- `stability`：`stable`、`quarantined` 或 `experimental`。
- `environments`：适用环境。
- `dataRequirements`：账号、种子数据或公开数据假设。
- `createdFrom`：用例来源，通常是原始自然语言请求。

常用命令：

```bash
npm run webtest:validate-cases
npm run webtest:query-cases -- --tag smoke
npm run webtest:query-cases -- --stability quarantined
```
