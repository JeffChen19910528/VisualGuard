import { existsSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { _electron } from 'playwright';
import { RUN_RULES, ruleOutcomes } from '../checks/rules.js';
import { runtimeLog } from '../checks/runtime.js';
import { attachEvidence } from '../evidence.js';
import { capture, inspect, stabilize, type Collected, type RunContext } from '../testcase.js';
import { compareViewports, type ViewportCase } from '../viewportcompare.js';
import type { CaseEvent, Emit, Job, Viewport } from '../types.js';
import { routeSteps } from './tree.js';

/** A source folder is started with the Electron it already has installed; nothing is added to it. */
export function electronCommand(appPath: string): { executablePath: string; args: string[] } {
  if (!statSync(appPath).isDirectory()) return { executablePath: appPath, args: [] };
  const dist = path.join(appPath, 'node_modules', 'electron', 'dist');
  const binary = process.platform === 'win32' ? 'electron.exe' : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron';
  const executablePath = path.join(dist, binary);
  if (!existsSync(executablePath)) throw new Error('專案資料夾內沒有安裝 Electron（node_modules/electron），VisualGuard 不會替專案安裝套件');
  return { executablePath, args: [appPath] };
}

/** Electron windows are web pages, so the full set of web rules applies. */
export async function runElectron(job: Job, proxyUrl: string, blocked: Map<string, string>, emit: Emit): Promise<void> {
  const command = electronCommand(job.app!.path!);
  const routes = job.routes ?? ['/'], viewports = job.viewports ?? [];
  const run: RunContext = {
    job, origin: 'file:///', enabled: new Set(job.rules ?? RUN_RULES), timeout: job.timeoutMs ?? 30000, viewportWidths: viewports.map(v => v.width),
    shots: path.join(job.outDir, 'screenshots'), diffs: path.join(job.outDir, 'diffs'), electron: true,
  };
  await mkdir(run.shots, { recursive: true }); await mkdir(run.diffs, { recursive: true });
  const total = routes.length * viewports.length;
  let done = 0;

  async function runCase(route: string, viewport: Viewport, id: number): Promise<CaseEvent> {
    const startedAt = new Date().toISOString();
    const file = `${String(id).padStart(4, '0')}-electron-${viewport.name.replace(/[^A-Za-z0-9_-]/g, '_')}`;
    const out: Collected = { findings: [], notes: [], notAssessed: new Map(), names: [], title: '' };
    let status = 'Completed', error: string | undefined, version = 'electron';
    const log = runtimeLog(run.origin);
    blocked.clear();
    const args = [...command.args, ...(job.app!.args ?? []), `--proxy-server=${proxyUrl}`, '--disable-background-networking', '--force-device-scale-factor=1'];
    // Chromium's sandbox cannot start on Linux runners without extra privileges for a downloaded binary.
    if (process.platform === 'linux' && process.env.VISUALGUARD_ELECTRON_NO_SANDBOX === '1') args.push('--no-sandbox');
    let app: Awaited<ReturnType<typeof _electron.launch>> | undefined;
    try {
      app = await _electron.launch({ executablePath: command.executablePath, args, timeout: run.timeout });
      const page = await app.firstWindow({ timeout: run.timeout });
      page.setDefaultTimeout(run.timeout);
      log.attach(page);
      version = `Electron ${await app.evaluate(() => process.versions.electron)}`;
      const window = await app.browserWindow(page);
      await window.evaluate((w: any, size: { width: number; height: number }) => { w.unmaximize(); w.setContentSize(size.width, size.height); }, viewport);
      await page.waitForLoadState('load');
      // Reload so that errors thrown during start-up are observed by the listeners above.
      await page.reload({ waitUntil: 'load' });
      for (const step of routeSteps(route))
        await page.getByRole('button', { name: step, exact: true }).or(page.getByRole('link', { name: step, exact: true })).or(page.getByRole('tab', { name: step, exact: true })).first().click();
      await stabilize(page, run.timeout, out);
      await capture(run, page, viewport, route, 'electron', file, out);
      await inspect(run, page, viewport, file, viewport.width >= Math.max(...run.viewportWidths), out);
      out.findings.push(...log.findings(out.screenshot));
      if (blocked.size) out.notes.push(`安全政策封鎖了 ${blocked.size} 個請求`);
      await attachEvidence(out.findings, out.screenshot, 1, path.join(run.shots, file));
    } catch (e) {
      status = 'LoadFailed'; error = log.redact(String(e).split('\n')[0]);
      out.findings.push({ ruleId: 'VG-RUN-001', confidence: 'High', confidenceReason: '應用程式未啟動或無法到達指定畫面', source: 'App Runtime', message: `畫面載入失敗：${error}`, measurements: {} });
    } finally {
      await app?.close().catch(() => {});
    }
    const findings = out.findings.filter(f => run.enabled.has(f.ruleId));
    const checks = ruleOutcomes({ enabled: run.enabled, findings, notAssessed: out.notAssessed, status, error, widestViewport: viewport.width >= Math.max(...run.viewportWidths) });
    return { type: 'testcase', route, url: `electron:${route}`, browser: 'electron', browserVersion: version, viewport, startedAt, finishedAt: new Date().toISOString(),
      status, error, title: out.title, notes: out.notes, screenshot: out.screenshot, visual: out.visual, findings, checks, names: out.names };
  }

  for (const route of routes) {
    const items: ViewportCase[] = [];
    for (const viewport of viewports) {
      emit({ type: 'progress', done, total, message: `electron · ${viewport.name} · ${route}` });
      const event = await runCase(route, viewport, ++done);
      items.push({ viewport, names: event.names ?? [], event });
    }
    compareViewports(items);
    for (const item of items) { delete item.event.names; emit({ ...item.event }); }
  }
  emit({ type: 'progress', done: total, total, message: '完成' });
}
