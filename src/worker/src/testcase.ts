import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { newContext } from './browser.js';
import { domChecks } from './domchecks.js';
import { axeCheck } from './checks/axe.js';
import { breakpointCheck } from './checks/breakpoints.js';
import { explore } from './checks/explore.js';
import { focusCheck } from './checks/focus.js';
import { RUN_RULES, ruleOutcomes } from './checks/rules.js';
import { runtimeLog, type RuntimeLog } from './checks/runtime.js';
import { checkBaseline } from './checks/visual.js';
import { attachEvidence } from './evidence.js';
import { caseFile } from './matrix.js';
import { type BrowserName, type CaseEvent, type Finding, type Job, type Viewport, type VisualResult } from './types.js';

const MAX_HEIGHT = 10000;
const STABILIZE = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}';
const firstLine = (e: unknown) => String(e).split('\n')[0];

/** Settings shared by every case of one run. */
export interface RunContext {
  job: Job;
  origin: string;
  enabled: Set<string>;
  timeout: number;
  viewportWidths: number[];
  shots: string;
  diffs: string;
  electron?: boolean;
}

export interface CaseSpec { browser: Browser; browserName: BrowserName; viewport: Viewport; route: string; id: number; blocked: Map<string, string> }

/** What the checks of one case accumulate. */
export interface Collected {
  findings: Finding[];
  notes: string[];
  notAssessed: Map<string, string>;
  names: string[];
  title: string;
  screenshot?: string;
  visual?: VisualResult;
}

export async function createRunContext(job: Job, origin: string, electron = false): Promise<RunContext> {
  const run: RunContext = {
    job, origin, electron, enabled: new Set(job.rules ?? RUN_RULES), timeout: job.timeoutMs ?? 30000, viewportWidths: (job.viewports ?? []).map(v => v.width),
    shots: path.join(job.outDir, 'screenshots'), diffs: path.join(job.outDir, 'diffs'),
  };
  await mkdir(run.shots, { recursive: true }); await mkdir(run.diffs, { recursive: true });
  return run;
}

export const isWidest = (run: RunContext, viewport: Viewport) => viewport.width >= Math.max(...run.viewportWidths);

/** The outcome of a case whose browser never started: nothing was assessed. */
export function unavailableCase(run: RunContext, browserName: BrowserName, viewport: Viewport, route: string, reason: string): CaseEvent {
  return { type: 'testcase', route, url: new URL(route, run.origin).href, browser: browserName, viewport, status: 'NotAssessed', error: `瀏覽器無法啟動：${reason}`,
    findings: [], checks: RUN_RULES.map(ruleId => ({ ruleId, outcome: 'NotAssessed', note: '瀏覽器無法啟動' })), names: [] };
}

export async function runCase(run: RunContext, spec: CaseSpec): Promise<CaseEvent> {
  const { browser, browserName, viewport, route, blocked } = spec;
  const startedAt = new Date().toISOString();
  const url = new URL(route, run.origin).href;
  const file = caseFile(spec.id, browserName, viewport.name);
  const widestViewport = isWidest(run, viewport);
  const log = runtimeLog(run.origin);
  const out: Collected = { findings: [], notes: [], notAssessed: new Map(), names: [], title: '' };
  let status = 'Completed', error: string | undefined;

  blocked.clear();
  const context = await newContext(browser, viewport, run.job.storageStatePath);
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(run.timeout);
    await page.clock.setFixedTime(new Date('2025-01-15T04:00:00Z'));
    log.attach(page);

    const loadProblem = await load(page, url, run.timeout, log);
    if (loadProblem) {
      status = 'LoadFailed'; error = loadProblem;
      await recordLoadFailure(page, path.join(run.shots, `${file}.png`), loadProblem, log.clean(url), out);
    } else {
      await stabilize(page, run.timeout, out);
      await capture(run, page, viewport, route, browserName, file, out);
      await inspect(run, page, viewport, file, widestViewport, out);
      if (run.job.explore) out.notes.push(`安全探索點擊 ${(await explore(page, log.pageErrors)).clicked} 個控制項`);
    }

    out.findings.push(...log.findings(out.screenshot));
    if (blocked.size) out.notes.push(`安全政策封鎖了 ${blocked.size} 個請求：${[...blocked.keys()].slice(0, 5).join(', ')}`);
    // Element evidence is cropped from the capture, so it matches the measured boxes.
    await attachEvidence(out.findings, out.screenshot, viewport.dpr ?? 1, path.join(run.shots, file));
  } catch (e) {
    status = 'Error'; error = log.redact(firstLine(e));
  } finally {
    await context.close().catch(() => {});
  }

  const findings = out.findings.filter(f => run.enabled.has(f.ruleId));
  const checks = ruleOutcomes({ enabled: run.enabled, findings, notAssessed: out.notAssessed, status, error, widestViewport });
  return { type: 'testcase', route, url, browser: browserName, browserVersion: browser.version(), viewport, startedAt, finishedAt: new Date().toISOString(),
    status, error, title: out.title, notes: out.notes, screenshot: out.screenshot, visual: out.visual, findings, checks, names: out.names };
}

/** Returns why the page did not load, or undefined when it did. */
async function load(page: Page, url: string, timeout: number, log: RuntimeLog): Promise<string | undefined> {
  try {
    const response = await page.goto(url, { waitUntil: 'load', timeout });
    if (response && response.status() >= 400) return response.headers()['x-visualguard-blocked'] ? '被網路安全政策封鎖' : `HTTP ${response.status()}`;
  } catch (e) { return log.redact(firstLine(e)); }
}

async function recordLoadFailure(page: Page, shot: string, problem: string, url: string, out: Collected): Promise<void> {
  out.screenshot = await page.screenshot({ path: shot, timeout: 5000 }).then(() => shot, () => undefined);
  out.findings.push({ ruleId: 'VG-RUN-001', confidence: 'High', confidenceReason: '瀏覽器導覽失敗或伺服器回傳錯誤狀態', source: 'Browser Runtime', message: `頁面載入失敗：${problem}`, measurements: { url }, screenshot: out.screenshot });
}

/** Makes captures repeatable: network quiet, animations off, fonts ready. */
export async function stabilize(page: Page, timeout: number, out: Collected): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: Math.min(timeout, 5000) }).catch(() => out.notes.push('網路未在 5 秒內靜止'));
  await page.addStyleTag({ content: STABILIZE }).catch(() => out.notes.push('CSP 阻擋穩定化樣式'));
  await page.evaluate(() => Promise.race([document.fonts.ready.then(() => 0), new Promise(r => setTimeout(r, 3000))]));
  out.title = await page.title();
}

/** Full-page screenshot plus the comparison with its baseline. */
export async function capture(run: RunContext, page: Page, viewport: Viewport, route: string, browserName: BrowserName | 'electron', file: string, out: Collected): Promise<void> {
  const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0));
  const screenshot = path.join(run.shots, `${file}.png`);
  out.screenshot = screenshot;
  if (height > MAX_HEIGHT) out.notes.push(`頁面高 ${height}px，截圖只保留前 ${MAX_HEIGHT}px`);
  await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled', scale: 'device',
    clip: height > MAX_HEIGHT ? { x: 0, y: 0, width: viewport.width, height: MAX_HEIGHT } : undefined,
    mask: (run.job.maskSelectors ?? []).map(s => page.locator(s)), maskColor: '#ff00ff' });

  if (!run.enabled.has('VG-VIS-001')) return; // reported as Skipped
  await checkBaseline(run.job, route, browserName, viewport.name, screenshot, path.join(run.diffs, `${file}.png`), out);
}

/** DOM, accessibility, focus and breakpoint checks. A check that fails to run is marked, never passed. */
export async function inspect(run: RunContext, page: Page, viewport: Viewport, file: string, widestViewport: boolean, out: Collected): Promise<void> {
  try {
    const dom = await page.evaluate(domChecks, { scrollSelectors: run.job.scrollSelectors ?? [], touch: viewport.touch ?? false });
    out.findings.push(...dom.findings); out.names = dom.interactive;
  } catch (e) {
    for (const r of RUN_RULES.filter(r => /VG-(LAY|IMG|RSP)|VG-A11Y-006/.test(r))) out.notAssessed.set(r, `DOM 檢測失敗：${firstLine(e)}`);
  }
  try {
    const axe = await axeCheck(page, run.electron);
    out.findings.push(...axe.findings);
    if (axe.contrastUnknown) out.notAssessed.set('VG-A11Y-004', '部分文字的背景無法可靠計算，需人工檢查');
  } catch (e) { for (let i = 1; i <= 5; i++) out.notAssessed.set(`VG-A11Y-00${i}`, `axe-core 執行失敗：${firstLine(e)}`); }
  try { out.findings.push(...await focusCheck(page)); } catch { out.notAssessed.set('VG-A11Y-007', '鍵盤焦點檢查失敗'); }
  // Run once per route and browser, from the widest viewport.
  if (!widestViewport) return;
  try {
    const result = await breakpointCheck(page, viewport, run.viewportWidths, path.join(run.shots, `${file}-bp.png`));
    if (result.finding) out.findings.push(result.finding);
    else if (result.note) out.notAssessed.set('VG-RSP-003', result.note);
  } catch (e) { out.notAssessed.set('VG-RSP-003', `斷點檢查失敗：${firstLine(e)}`); }
}
