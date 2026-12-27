import { readFile, mkdir } from 'node:fs/promises';
import { engines, launch } from './browser.js';
import { startProxy } from './proxy.js';
import { startStatic } from './staticserver.js';
import { startApp } from './startapp.js';
import { originOf } from './netpolicy.js';
import { runTests } from './runner.js';
import { crawl } from './crawl.js';
import { diffImages } from './diff.js';
import { androidDriver } from './native/android.js';
import { runElectron } from './native/electron.js';
import { iosDriver } from './native/ios.js';
import { runNative } from './native/runner.js';
import { windowsDriver } from './native/windows.js';
import type { BrowserName, Emit, Job } from './types.js';

const emit: Emit = event => process.stdout.write(JSON.stringify(event) + '\n');

async function main() {
  const job = JSON.parse((await readFile(process.argv[2], 'utf8')).replace(/^\uFEFF/, '')) as Job;
  await mkdir(job.outDir, { recursive: true });

  if (job.type === 'probe') {
    for (const name of Object.keys(engines)) {
      try {
        const browser = await launch(name as BrowserName, 'http://127.0.0.1:9');
        emit({ type: 'browser', name, available: true, version: browser.version() });
        await browser.close();
      } catch (error) { emit({ type: 'browser', name, available: false, error: String(error).split('\n')[0] }); }
    }
    return;
  }
  if (job.type === 'diff') {
    const d = job.diff!;
    emit({ type: 'diff', ...await diffImages(d.before, d.after, d.out, job.tolerance?.pixelThreshold ?? 0.1, d.rects ?? []) });
    return;
  }

  if (job.platform === 'windows' || job.platform === 'android' || job.platform === 'ios') {
    const app = job.app!;
    const driver = job.platform === 'windows' ? windowsDriver({ path: app.path!, args: app.args })
      : job.platform === 'android' ? androidDriver({ ...app, id: app.id! })
      : iosDriver({ ...app, id: app.id! });
    await runNative(job, job.platform, driver, emit);
    return;
  }

  const cleanup: (() => unknown)[] = [];
  try {
    if (job.platform === 'electron') {
      // Page traffic goes through the guard proxy; only explicitly allowed origins get through.
      const proxy = await startProxy({ allowedOrigins: [], allowLoopback: false, allowPrivate: false, ...job.policy });
      cleanup.push(proxy.close);
      await runElectron(job, proxy.url, proxy.blocked, emit);
      return;
    }
    let origin = job.baseUrl ?? '';
    const policy = { allowedOrigins: [] as string[], allowLoopback: false, allowPrivate: false, ...job.policy };
    if (job.staticRoot) {
      const server = await startStatic(job.staticRoot);
      cleanup.push(server.close);
      origin = server.url;
      policy.loopbackOrigins = [originOf(origin)];
    } else if (job.startApp) {
      cleanup.push(await startApp(job.startApp, 90000));
      origin = job.startApp.url;
    }
    policy.allowedOrigins = [...policy.allowedOrigins, originOf(origin)];
    const createProxy = async () => {
      const proxy = await startProxy(policy);
      cleanup.push(proxy.close);
      return proxy;
    };
    if (job.type === 'crawl') await crawl(job, origin, (await createProxy()).url, emit);
    else await runTests(job, origin, createProxy, emit);
  } finally {
    for (const close of cleanup.reverse()) await close();
  }
}

main().then(() => { emit({ type: 'done' }); process.stdout.write('', () => process.exit(0)); })
  .catch(error => { emit({ type: 'fatal', message: String(error?.message ?? error).split('\n')[0] }); process.stdout.write('', () => process.exit(1)); });
