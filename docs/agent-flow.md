# Agent Flow

The agent follows `observe -> plan -> act -> verify -> promote`.

## Observe

`agent/observation.ts` reads the current page state:

- URL and title.
- Headings and visible text.
- Interactive elements such as links, buttons, inputs, roles, labels, placeholders, and test IDs.
- A compact fingerprint for comparison and cache diagnostics.

## Plan

`compiler/` produces a `DraftPlan` from Markdown or natural language. Recognized rules become candidate `TestStep` objects. Unrecognized lines are preserved as `unresolvedIntents` instead of failing compilation.

Low-confidence steps set `reviewRequired=true`. A draft can only become a formal `TestPlan` when there are no unresolved intents and no review-required steps, unless a caller explicitly validates and promotes it.

## Act

`agent-run` can run in two modes:

- `--dry-run` prints the `Observation`, `DraftPlan`, confidence, and decision. It does not execute browser actions or update cases.
- Normal mode executes only when the draft is promotable and confidence is high enough.

## Verify

The execution layer runs Playwright steps, captures trace and page diagnostics, classifies failures, and writes `report.json` plus `report.md`.

Failure classes are:

- `locator_drift`
- `navigation_drift`
- `assertion_mismatch`
- `data_missing`
- `permission_blocked`
- `network_error`
- `environment_error`
- `semantic_change`
- `unknown`

Locator drift may produce `healedLocator` and an automatic healing suggestion. Flow changes and assertion semantic changes only produce repair suggestions for review.

## Promote

Promotion is intentionally separate from execution. `compile-case --promote` writes a formal `TestPlan` only when the draft is promotable. Locator healing can be applied with `webtest:apply-healing` after review; semantic repairs should be edited and validated before they enter `tests/e2e/cases/`.
