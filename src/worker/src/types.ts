export interface Viewport { name: string; width: number; height: number; dpr?: number; touch?: boolean }
export interface NetPolicy { allowedOrigins: string[]; allowLoopback: boolean; allowPrivate: boolean; loopbackOrigins?: string[] }
export interface MaskRect { x: number; y: number; width: number; height: number }
export interface BaselineRef { path: string; rects?: MaskRect[] }
export type Platform = 'web' | 'windows' | 'electron' | 'android' | 'ios';
/** A non-web target. `id` is an Android package (optionally /activity) or an iOS bundle id. */
export interface AppTarget { path?: string; args?: string[]; id?: string; device?: string; appiumUrl?: string }
export interface Job {
  platform?: Platform;
  app?: AppTarget;
  type: 'crawl' | 'test' | 'diff' | 'probe';
  outDir: string;
  baseUrl?: string;
  staticRoot?: string;
  startApp?: { cwd: string; script: string; url: string; npmCli: string };
  policy?: Partial<NetPolicy>;
  routes?: string[];
  browsers?: BrowserName[];
  viewports?: Viewport[];
  timeoutMs?: number;
  rules?: string[];
  maskSelectors?: string[];
  scrollSelectors?: string[];
  baselines?: Record<string, BaselineRef>;
  tolerance?: { pixelThreshold: number; maxDiffRatio: number };
  storageStatePath?: string;
  explore?: boolean;
  crawl?: { maxPages: number; maxDepth: number };
  diff?: { before: string; after: string; rects?: MaskRect[]; out: string };
}
export type BrowserName = 'chromium' | 'firefox' | 'webkit';
export type Severity = 'Critical' | 'High' | 'Medium' | 'Low' | 'Info';
export interface Finding {
  ruleId: string;
  severity?: Severity;
  confidence: 'High' | 'Medium' | 'Low';
  confidenceReason: string;
  source: 'DOM Rule' | 'CSS Rule' | 'Visual Diff' | 'axe-core' | 'Browser Runtime' | 'UI Tree' | 'App Runtime';
  selector?: string;
  message: string;
  measurements?: Record<string, unknown>;
  box?: MaskRect;
  screenshot?: string;
}
export interface CheckResult { ruleId: string; outcome: 'Passed' | 'Failed' | 'NotAssessed' | 'Blocked' | 'Skipped'; note?: string }
export interface VisualResult { status: 'NoBaseline' | 'Match' | 'Different'; diffPixels?: number; diffRatio?: number; diffPath?: string; regions?: MaskRect[]; baselinePath?: string }
export const caseKey = (route: string, browser: string, viewport: string) => `${route}|${browser}|${viewport}`;

/** A line written to the backend. */
export type Emit = (event: Record<string, unknown>) => void;

export interface CaseEvent {
  type: 'testcase';
  route: string;
  url: string;
  /** Browser engine for web targets, platform name for applications. */
  browser: BrowserName | Platform;
  browserVersion?: string;
  viewport: Viewport;
  startedAt?: string;
  finishedAt?: string;
  status: string;
  error?: string;
  title?: string;
  notes?: string[];
  screenshot?: string;
  visual?: VisualResult;
  findings: Finding[];
  checks: CheckResult[];
  /** Controls seen, for the cross-viewport comparison only; removed before the event is written. */
  names?: string[];
}
