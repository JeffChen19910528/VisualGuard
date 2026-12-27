import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import { RUN_RULES, ruleOutcomes } from '../checks/rules.js';
import { compareToBaseline } from '../checks/visual.js';
import { attachEvidence } from '../evidence.js';
import { compareViewports, type ViewportCase } from '../viewportcompare.js';
import { caseKey, type CaseEvent, type Emit, type Finding, type Job, type MaskRect, type Platform, type Viewport, type VisualResult } from '../types.js';
import { sleep, type AppDriver } from './driver.js';
import { findStep, routeSteps, treeChecks, type Screen } from './tree.js';

/** Rules a native UI tree can decide. Every other rule is reported as Skipped, never as passed. */
export const NATIVE_RULES = new Set(['VG-LAY-002', 'VG-LAY-003', 'VG-LAY-007', 'VG-A11Y-001', 'VG-A11Y-002', 'VG-RUN-001', 'VG-RUN-002', 'VG-RSP-001', 'VG-VIS-001']);

/** Windows has no touch target minimum, so that rule must not appear as passed there. */
export const applicableRules = (platform: Platform): Set<string> =>
  platform === 'windows' ? new Set([...NATIVE_RULES].filter(rule => rule !== 'VG-LAY-007')) : NATIVE_RULES;

async function paint(file: string, areas: MaskRect[]): Promise<void> {
  if (!areas.length) return;
  const image = PNG.sync.read(await readFile(file));
  for (const a of areas)
    for (let y = Math.max(0, a.y); y < Math.min(image.height, a.y + a.height); y++)
      for (let x = Math.max(0, a.x); x < Math.min(image.width, a.x + a.width); x++) image.data.set([255, 0, 255, 255], (y * image.width + x) * 4);
  await writeFile(file, PNG.sync.write(image));
}

export async function runNative(job: Job, platform: Platform, driver: AppDriver, emit: Emit): Promise<void> {
  const routes = job.routes ?? ['/'], viewports = job.viewports ?? [];
  const enabled = new Set(job.rules ?? RUN_RULES);
  const shots = path.join(job.outDir, 'screenshots'), diffs = path.join(job.outDir, 'diffs');
  await mkdir(shots, { recursive: true }); await mkdir(diffs, { recursive: true });
  const total = routes.length * viewports.length;
  let done = 0;

  async function runCase(route: string, viewport: Viewport, id: number): Promise<CaseEvent> {
    const startedAt = new Date().toISOString();
    const file = `${String(id).padStart(4, '0')}-${platform}-${viewport.name.replace(/[^A-Za-z0-9_-]/g, '_')}`;
    const findings: Finding[] = [];
    const notAssessed = new Map<string, string>();
    let screenshot: string | undefined, visual: VisualResult | undefined, screen: Screen | undefined;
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
      await paint(shot, screen.volatile);
      const tree = treeChecks(screen);
      findings.push(...tree.findings); names = tree.interactive;
      if (enabled.has('VG-VIS-001')) {
        const result = await compareToBaseline(job.baselines?.[caseKey(route, platform, viewport.name)], shot, path.join(diffs, `${file}.png`),
          job.tolerance?.pixelThreshold ?? 0.1, job.tolerance?.maxDiffRatio ?? 0.001);
        visual = result.visual;
        if (result.finding) findings.push(result.finding);
        if (result.note) notAssessed.set('VG-VIS-001', result.note);
      }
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
      status, error, title: screen?.root.name.slice(0, 200) ?? '', notes: [], screenshot, visual, findings: kept, checks, names };
  }

  try {
    for (const route of routes) {
      const items: ViewportCase[] = [];
      for (const viewport of viewports) {
        emit({ type: 'progress', done, total, message: `${platform} · ${viewport.name} · ${route}` });
        const event = await runCase(route, viewport, ++done);
        items.push({ viewport: event.viewport, names: event.names ?? [], event });
      }
      compareViewports(items);
      for (const item of items) { delete item.event.names; emit({ ...item.event }); }
    }
  } finally {
    await driver.dispose().catch(() => {});
  }
  emit({ type: 'progress', done: total, total, message: '完成' });
}
