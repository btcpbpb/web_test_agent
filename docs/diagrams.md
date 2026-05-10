# Web Test Agent Diagrams

This document collects the high-level Mermaid diagrams for the current Agent + CLI + Test Framework architecture.

## Architecture

```mermaid
flowchart TB
  User[User / CI] --> CLI[CLI Layer]

  CLI --> Webtest[npm run webtest]
  CLI --> Compile[npm run webtest:compile-case]
  CLI --> RunCases[npm run webtest:run-cases]
  CLI --> Suite[npm run webtest:suite]
  CLI --> AgentRun[npm run webtest:agent-run]

  AgentRun --> Agent[Agent Layer]
  Agent --> Observation[observation.ts]
  Agent --> Planner[planner.ts]
  Agent --> Decision[decision.ts]
  Agent --> Confidence[confidence.ts]
  Agent --> LLM[llm-client.ts]

  Compile --> Compiler[Compiler Layer]
  Compiler --> RuleParser[rule-parser.ts]
  Compiler --> DraftPlan[DraftPlan / DraftStep / UnresolvedIntent]
  DraftPlan --> TestPlan[TestPlan]

  Webtest --> RunnerFacade[runner.ts facade]
  RunCases --> RunnerFacade
  Suite --> SuiteSpec[web-agent.suite.spec.ts]
  RunnerFacade --> Execution[Test Framework Layer]

  Execution --> ExecutePlan[execution/execute-plan.ts]
  Execution --> RunPlan[execution/run-plan.ts]
  ExecutePlan --> Actions[actions/run-step.ts]
  Actions --> Locators[locators/locator-resolver.ts]
  Locators --> Healing[healing/locator-healing.ts]

  Execution --> Diagnostics[diagnostics/page-observation.ts]
  Execution --> Classification[classification/failure-classifier.ts]
  Execution --> Cache[cache/replay-cache.ts + cache-db.ts]
  Execution --> Reports[reports/markdown-report.ts + dashboard]

  Cache --> ReplaySpec[web-agent.replay.spec.ts]
  ReplaySpec --> Playwright[Playwright Test Runner]
  SuiteSpec --> Playwright
  Execution --> Playwright

  Playwright --> Artifacts[trace / screenshot / page summary / fingerprint]
  Reports --> Report[report.json / report.md / report.html]
```

## Agent Flow

```mermaid
flowchart TD
  Start[agent-run --case / --plan] --> Observe[Observe Page]
  Observe --> Observation[Observation: url, title, headings, visibleText, interactiveElements, fingerprint]

  Observation --> Plan[Plan]
  Plan --> Draft[DraftPlan]
  Draft --> Parsed{Rules recognized?}

  Parsed -- Yes --> CandidateSteps[Candidate TestStep]
  Parsed -- No --> Unresolved[UnresolvedIntent]

  CandidateSteps --> Confidence[Estimate Confidence]
  Unresolved --> Review[reviewRequired = true]
  Confidence --> Decision{Decision}

  Decision -- dry-run --> DryRun[Output Observation + DraftPlan + Decision only]
  Decision -- review required --> Review
  Decision -- executable --> Act[Execute TestPlan]

  Act --> Verify[Verify via Playwright]
  Verify --> Classified[Failure Classification]
  Classified --> Suggestion[Repair Suggestion / Healed Locator]
  Suggestion --> Report[report.json / report.md]

  Report --> Promote{Promote?}
  Promote -- locator drift reviewed --> ApplyHealing[apply-healing]
  Promote -- semantic / flow change --> ManualReview[Manual Review]
  Promote -- passed / validated --> FormalCase[tests/e2e/cases/*.plan.json]
```

## Execution And Cache Flow

```mermaid
flowchart TD
  Input[TestPlan / Markdown Case] --> Runner[runner.ts facade]
  Runner --> Normalize[Normalize TestPlan]
  Normalize --> CacheKey[Create Cache Identity]

  CacheKey --> CacheFields[
    planHash +
    browserProfile +
    project +
    storageStateHash +
    environment +
    appVersion +
    runnerVersion +
    playwrightVersion
  ]

  CacheFields --> CacheLookup{Cache hit?}

  CacheLookup -- Yes --> CliReplay[Playwright CLI Replay]
  CliReplay --> ReplayPassed{Replay passed?}
  ReplayPassed -- Yes --> CliReport[Generate passed report]
  ReplayPassed -- No --> Programmatic[Programmatic Execution]

  CacheLookup -- No --> Programmatic

  Programmatic --> Browser[Launch Browser Profile]
  Browser --> Steps[Execute Steps]
  Steps --> Actions[Action Runner]
  Actions --> Locator[Locator Resolver]
  Locator --> Heal{Locator drift?}

  Heal -- Yes --> AutoHeal[Auto healing candidate]
  Heal -- No --> StepResult[Step Result]

  AutoHeal --> StepResult
  StepResult --> Diagnostics[Trace / Screenshot / Summary / Fingerprint / Step Observations]
  Diagnostics --> Classifier[Failure Classifier]
  Classifier --> Report[report.json + report.md]
  Report --> CacheUpdate[Update Replay Cache]
```

## Compile-Case Flow

```mermaid
flowchart TD
  Source[Markdown / Natural Language] --> Compiler[compile-case.ts]
  Compiler --> Rules[compiler/rule-parser.ts]
  Rules --> Parsed{Step recognized?}

  Parsed -- Yes --> DraftStep[DraftStep with candidate TestStep]
  Parsed -- No --> UnresolvedIntent[UnresolvedIntent]

  DraftStep --> LowConfidence{confidence < threshold?}
  LowConfidence -- Yes --> ReviewRequired[reviewRequired = true]
  LowConfidence -- No --> CandidatePlan[Candidate TestPlan]

  UnresolvedIntent --> DraftPlan[DraftPlan]
  ReviewRequired --> DraftPlan
  CandidatePlan --> DraftPlan

  DraftPlan --> Promotable{No unresolved + no reviewRequired?}
  Promotable -- No --> OutputDraft[Output DraftPlan]
  Promotable -- Yes --> OutputPlan[Output formal TestPlan]

  OutputDraft --> Review[Human / Agent Review]
  Review --> Promote[--promote or validated]
  Promote --> OutputPlan
```
