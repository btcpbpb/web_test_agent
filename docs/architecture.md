# Web Test Agent Architecture

The project is organized as three layers: Agent, CLI, and Test Framework.

For visual references, see `docs/diagrams.md`.

## Agent Layer

`tools/web-test-agent/agent/` turns page state and user intent into reviewable test drafts.

- `observation.ts` captures URL, title, headings, visible text, interactive elements, and a stable fingerprint.
- `planner.ts` creates a `DraftPlan` from a Markdown case or existing `TestPlan`.
- `decision.ts` chooses dry-run, execute, or review-required.
- `confidence.ts` scores deterministic parser confidence and observation risk.
- `llm-client.ts` is a replaceable client boundary. The default implementation is deterministic and does not require a model key.

The agent layer never mutates formal test cases directly. Locator drift can produce healing suggestions; flow or assertion changes require review.

## CLI Layer

The CLI layer keeps existing commands stable:

- `npm run webtest`
- `npm run webtest:compile-case`
- `npm run webtest:run-cases`
- `npm run webtest:suite`
- `npm run webtest:validate-cases`
- `npm run webtest:query-cases`
- `npm run webtest:agent-run`

`runner.ts` is now a facade that re-exports the execution API and preserves the original command entry point. `compile-case.ts` is also a facade over `compiler/`, and `run-cases.ts` coordinates suite execution, retries, workers, browser project, and browser profile.

## Test Framework Layer

The test framework layer owns Playwright execution and long-lived test assets.

- `execution/` runs plans and pages.
- `actions/` maps `TestStep` actions to Playwright operations.
- `locators/` resolves semantic locators and supports locator healing.
- `diagnostics/` captures summaries, fingerprints, and step observations.
- `classification/` maps failures to stable failure classes.
- `cache/` owns CLI replay cache integration.
- `reports/` renders machine and human readable output.

Formal cases remain data files under `tests/e2e/cases/**/*.plan.json`. The stable Playwright entry points are still `tests/e2e/web-agent.replay.spec.ts` and `tests/e2e/web-agent.suite.spec.ts`.

## Compatibility

Report paths, cache paths, and Playwright replay behavior remain compatible. Cache identity now includes browser profile, Playwright project, storage state hash, environment, data seed, and runner/browser versions so parallel browser matrices do not reuse incompatible snapshots.
