import { mkdir } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import type { Browser } from 'playwright';
import { launch } from './browser.js';
import { RUN_RULES } from './checks/rules.js';
import { orderedPool } from './pool.js';
import type { GuardProxy } from './proxy.js';
import { runCase, unavailableCase, type RunContext } from './testcase.js';
import { compareViewports, type ViewportCase } from './viewportcompare.js';
import type { BrowserName, Emit, Job } from './types.js';

/** Each slot is its own browser process, so the number stays small whatever the machine. */
const concurrency = () => Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));

interface Slot { proxy: GuardProxy; name?: BrowserName; browser?: Browser }

/**
 * A unit is one route in one browser: its viewports run one after another so they can be compared.
 * Units run in parallel, each slot with its own proxy so blocked requests stay attributed to the right case.
 */
export async function runTests(job: Job, origin: string, createProxy: () => Promise<GuardProxy>, emit: Emit): Promise<void> {
  const routes = job.routes ?? [], viewports = job.viewports ?? [], browsers = job.browsers ?? ['chromium'];
  const run: RunContext = {
    job, origin, enabled: new Set(job.rules ?? RUN_RULES), timeout: job.timeoutMs ?? 30000, viewportWidths: viewports.map(v => v.width),
    shots: path.join(job.outDir, 'screenshots'), diffs: path.join(job.outDir, 'diffs'),
  };
  await mkdir(run.shots, { recursive: true }); await mkdir(run.diffs, { recursive: true });

  const units = browsers.flatMap(browserName => routes.map(route => ({ browserName, route })));
  const total = units.length * viewports.length;
  const launchErrors = new Map<BrowserName, string>();
  const slots: Promise<Slot>[] = [];
  let done = 0;

  const browserFor = async (slot: Slot, name: BrowserName): Promise<Browser | undefined> => {
    if (slot.name === name) return slot.browser;
    await slot.browser?.close().catch(() => {});
    slot.name = name; slot.browser = undefined;
    if (launchErrors.has(name)) return undefined;
    try { slot.browser = await launch(name, slot.proxy.url); } catch (error) { launchErrors.set(name, String(error).split('\n')[0]); }
    return slot.browser;
  };

  try {
    await orderedPool(units.length, concurrency(), async (index, slotNumber) => {
      const { browserName, route } = units[index];
      const slot = await (slots[slotNumber] ??= createProxy().then(proxy => ({ proxy })));
      const browser = await browserFor(slot, browserName);
      const items: ViewportCase[] = [];
      for (const [v, viewport] of viewports.entries()) {
        emit({ type: 'progress', done, total, message: `${browserName} · ${viewport.name} · ${route}` });
        const event = browser
          ? await runCase(run, { browser, browserName, viewport, route, id: index * viewports.length + v + 1, blocked: slot.proxy.blocked })
          : unavailableCase(run, browserName, viewport, route, launchErrors.get(browserName) ?? '');
        done++;
        items.push({ viewport, names: event.names ?? [], event });
      }
      compareViewports(items);
      return items.map(item => item.event);
    }, events => { for (const event of events) { delete event.names; emit({ ...event }); } });
  } finally {
    for (const slot of await Promise.all(slots.filter(Boolean))) await slot.browser?.close().catch(() => {});
  }
  emit({ type: 'progress', done: total, total, message: '完成' });
}
