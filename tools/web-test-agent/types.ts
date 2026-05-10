export type StepAction =
  | "goto"
  | "click"
  | "doubleClick"
  | "rightClick"
  | "fill"
  | "clear"
  | "press"
  | "keyboardShortcut"
  | "focus"
  | "blur"
  | "hover"
  | "dragAndDrop"
  | "selectOption"
  | "check"
  | "uncheck"
  | "setRadio"
  | "uploadFile"
  | "wait"
  | "waitForLink"
  | "waitForURL"
  | "waitForResponse"
  | "expectResponse"
  | "openFirstLink"
  | "openRandomLink"
  | "scrollTo"
  | "scrollIntoView"
  | "scrollUntilVisible"
  | "expectHidden"
  | "expectVisible"
  | "expectText"
  | "expectURL"
  | "expectVideoPlaying"
  | "expectEnabled"
  | "expectDisabled"
  | "expectValue"
  | "expectCount"
  | "expectAttribute"
  | "expectTitle"
  | "expectDownload"
  | "expectNewPage"
  | "expectScreenshot"
  | "expectToast"
  | "expectDialog"
  | "acceptDialog"
  | "dismissDialog"
  | "frameClick"
  | "frameFill"
  | "frameExpectVisible"
  | "mockRoute"
  | "setViewport"
  | "setGeolocation"
  | "setPermissions"
  | "saveStorageState";

export interface TestStep {
  action: StepAction;
  target?: string;
  source?: string;
  value?: string;
  expected?: string;
  attribute?: string;
  path?: string;
  url?: string;
  method?: string;
  status?: number;
  count?: number;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  latitude?: number;
  longitude?: number;
  files?: string[];
  permissions?: string[];
  timeout?: number;
  note?: string;
}

export interface TestPlan {
  id: string;
  title: string;
  baseUrl?: string;
  tags?: string[];
  owner?: string;
  priority?: "P0" | "P1" | "P2" | "P3";
  stability?: "stable" | "quarantined" | "experimental";
  environments?: string[];
  dataRequirements?: string[];
  createdFrom?: {
    type: "natural-language" | "manual" | "imported";
    source?: string;
    createdAt?: string;
  };
  steps: TestStep[];
  metadata?: Record<string, unknown>;
}

export interface CliOptions {
  planPath?: string;
  casePath?: string;
  baseUrl?: string;
  headed: boolean;
  outputDir: string;
  updateCache: boolean;
  storageState?: string;
  preferCliReplay?: boolean;
  project?: string;
  browserProfile?: BrowserProfileName;
}

export type BrowserProfileName =
  | "chromium-desktop"
  | "firefox-desktop"
  | "webkit-desktop"
  | "chromium-mobile";

export interface LocatorHeal {
  original: string;
  replacement: string;
  strategy: string;
  score?: number;
}

export interface StepObservationRef {
  before?: string;
  after?: string;
  beforeHash?: string;
  afterHash?: string;
}

export interface ObservationDirs {
  runDir?: string;
  cacheDir?: string;
}

export type FailureClass =
  | "locator_drift"
  | "navigation_drift"
  | "assertion_mismatch"
  | "data_missing"
  | "permission_blocked"
  | "network_error"
  | "environment_error"
  | "semantic_change"
  | "unknown";

export interface RepairSuggestion {
  kind: "auto_heal_locator" | "review_flow" | "review_assertion" | "fix_data" | "fix_environment" | "manual_review";
  summary: string;
  targetStep?: number;
  candidateStep?: TestStep;
  confidence: number;
}

export interface StepReport {
  index: number;
  action: StepAction;
  target?: string;
  value?: string;
  status: "passed" | "failed";
  durationMs: number;
  error?: string;
  healed?: LocatorHeal;
  healedLocator?: LocatorHeal;
  failureClass?: FailureClass;
  repairSuggestion?: RepairSuggestion;
  observation?: StepObservationRef;
}

export interface RunReport {
  id: string;
  title: string;
  status: "passed" | "failed" | "healed";
  classification: "passed" | "healed" | FailureClass;
  failureClass: FailureClass;
  repairSuggestion?: RepairSuggestion;
  healedLocator?: LocatorHeal;
  startedAt: string;
  durationMs: number;
  engine: "playwright-cli" | "programmatic";
  baseUrl?: string;
  cache: {
    key: string;
    hit: boolean;
    specPath: string;
    planHash: string;
    appVersion: string;
    environment: string;
    runnerVersion: string;
    playwrightVersion: string;
    browserProfile: string;
    project: string;
    storageStateHash: string;
  };
  cliReplay?: {
    attempted: boolean;
    passed: boolean;
    durationMs: number;
    stdout?: string;
    stderr?: string;
    error?: string;
  };
  artifacts: {
    outputDir: string;
    reportJson: string;
    reportMd: string;
    trace?: string;
    screenshot?: string;
    pageSummary?: string;
    pageFingerprint?: string;
    stepObservations?: string;
    healingSuggestions?: string;
    replaySpec: string;
    planSnapshot: string;
  };
  steps: StepReport[];
  healing: LocatorHeal[];
  error?: string;
}

export interface DraftStep {
  index: number;
  source: string;
  candidate?: TestStep;
  confidence: number;
  reviewRequired: boolean;
  reason?: string;
}

export interface UnresolvedIntent {
  index: number;
  source: string;
  reason: string;
}

export interface DraftPlan {
  schema: "web-test-agent.draft-plan.v1";
  id: string;
  title: string;
  baseUrl?: string;
  tags?: string[];
  owner?: string;
  priority?: TestPlan["priority"];
  stability?: TestPlan["stability"];
  environments?: string[];
  dataRequirements?: string[];
  createdFrom?: TestPlan["createdFrom"];
  draftSteps: DraftStep[];
  unresolvedIntents: UnresolvedIntent[];
  candidatePlan?: TestPlan;
  reviewRequired: boolean;
}

export interface InteractiveElementObservation {
  tag: string;
  role?: string;
  text?: string;
  ariaLabel?: string;
  testId?: string;
  placeholder?: string;
  name?: string;
  href?: string;
}

export interface Observation {
  url: string;
  title: string;
  headings: string[];
  visibleText: string[];
  interactiveElements: InteractiveElementObservation[];
  fingerprint: string;
  generatedAt: string;
}
