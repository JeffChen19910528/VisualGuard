import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import { RUN_RULES, ruleOutcomes } from '../checks/rules.js';
import { checkBaseline, type VisualTarget } from '../checks/visual.js';
import { paint } from '../diff.js';
import { attachEvidence } from '../evidence.js';
import { caseFile, emitDone, runMatrix } from '../matrix.js';
import { type CaseEvent, type Emit, type Job, type MaskRect, type Platform, type Viewport } from '../types.js';
import { sleep, type AppDriver } from './driver.js';
import { findStep, routeSteps, treeChecks, type Screen } from './tree.js';

/** Rules a native UI tree can decide. Every other rule is reported as Skipped, never as passed. */
export const NATIVE_RULES = new Set(['VG-LAY-002', 'VG-LAY-003', 'VG-LAY-007', 'VG-A11Y-001', 'VG-A11Y-002', 'VG-RUN-001', 'VG-RUN-002', 'VG-RSP-001', 'VG-VIS-001']);

/** Windows has no touch target minimum, so that rule must not appear as passed there. */
export const applicableRules = (platform: Platform): Set<string> =>
  platform === 'windows' ? new Set([...NATIVE_RULES].filter(rule => rule !== 'VG-LAY-007')) : NATIVE_RULES;

/** Blanks the areas that change by themselves. */
async function maskFile(file: string, areas: MaskRect[]): Promise<void> {
  if (!areas.length) return;
  const image = PNG.sync.read(await readFile(file));
  for (const area of areas) paint(image, area);
  await writeFile(file, PNG.sync.write(image));
}

export async function runNative(job: Job, platform: Platform, driver: AppDriver, emit: Emit): Promise<void> {
  const routes = job.routes ?? ['/'], viewports = job.viewports ?? [];
  const enabled = new Set(job.rules ?? RUN_RULES);
  const shots = path.join(job.outDir, 'screenshots'), diffs = path.join(job.outDir, 'diffs');
  await mkdir(shots, { recursive: true }); await mkdir(diffs, { recursive: true });

  async function runCase(route: string, viewport: Viewport, id: number): Promise<CaseEvent> {
    const startedAt = new Date().toISOString();
    const file = caseFile(id, platform, viewport.name);
    const out: VisualTarget = { findings: [], notAssessed: new Map() };
    const { findings, notAssessed } = out;
    let screenshot: string | undefined, screen: Screen | undefined;
    let names: string[] = [], status = 'Completed', error: string | undefined;
    const shot = path.join(shots, `${file}.png`);
    try {
      await driver.open(viewport);
      for (const step of routeSteps(route)) {
        const node = findStep((await driver.snapshot(shot)).root, step);
        if (!node) throw new Error(`找不到步驟元素「${step}」`);
        await driver.activate(node);
      }
      await sleep(300);
      screen = await driver.snapshot(shot);
      screenshot = shot;
      await maskFile(shot, screen.volatile);
      const tree = treeChecks(screen);
      findings.push(...tree.findings); names = tree.interactive;
      if (enabled.has('VG-VIS-001')) await checkBaseline(job, route, platform, viewport.name, shot, path.join(diffs, `${file}.png`), out);
    } catch (e) {
      status = 'LoadFailed'; error = String((e as Error).message ?? e).split('\n')[0].slice(0, 300);
    }
    const crash = await driver.crash().catch(() => undefined);
    if (crash) {
      status = 'LoadFailed'; error ??= crash;
      findings.push({ ruleId: 'VG-RUN-002', severity: 'Critical', confidence: 'High', confidenceReason: '作業系統回報程式異常結束', source: 'App Runtime', message: `程式當機：${crash}`, measurements: { error: crash }, screenshot });
    }
    if (status === 'LoadFailed')
      findings.push({ ruleId: 'VG-RUN-001', confidence: 'High', confidenceReason: '程式未啟動或無法到達指定畫面', source: 'App Runtime', message: `畫面載入失敗：${error}`, measurements: {}, screenshot });
    await attachEvidence(findings, screenshot, 1, path.join(shots, file));
    await driver.close().catch(() => {});

    const kept = findings.filter(f => enabled.has(f.ruleId));
    const checks = ruleOutcomes({ enabled, findings: kept, notAssessed, status, error, widestViewport: true, applicable: applicableRules(platform) });
    // Report the size actually captured; a device viewport is only known once it has been measured.
    const size = viewport.name === 'Device' && screen ? { ...viewport, width: screen.width, height: screen.height, dpr: 1 } : viewport;
    return { type: 'testcase', route, url: `${platform}:${route}`, browser: platform, browserVersion: driver.version, viewport: size, startedAt, finishedAt: new Date().toISOString(),
      status, error, title: screen?.root.name.slice(0, 200) ?? '', notes: [], screenshot, visual: out.visual, findings: kept, checks, names };
  }

  try {
    await runMatrix(platform, routes, viewports, emit, runCase);
  } finally {
    await driver.dispose().catch(() => {});
  }
  emitDone(emit, routes.length * viewports.length);
}
