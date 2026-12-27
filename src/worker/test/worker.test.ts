// Tests run against the compiled output, exactly as the backend uses it.
import { afterAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import net from 'node:net';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { classifyIp, resolveAllowed, originOf } from '../dist/netpolicy.js';
import { startProxy } from '../dist/proxy.js';
import { safeResolve } from '../dist/staticserver.js';
import { diffImages } from '../dist/diff.js';
import { toRoute } from '../dist/crawl.js';
import { startApp } from '../dist/startapp.js';
import { launch, newContext } from '../dist/browser.js';
import { orderedPool } from '../dist/pool.js';

const work = await mkdtemp(path.join(tmpdir(), 'vg-worker-'));
afterAll(() => rm(work, { recursive: true, force: true }));
const listen = (server: net.Server) => new Promise<number>(done => server.listen(0, '127.0.0.1', () => done((server.address() as net.AddressInfo).port)));
const policy = (origins: string[], extra = {}) => ({ allowedOrigins: origins, allowLoopback: false, allowPrivate: false, ...extra });

describe('network policy (security)', () => {
  it('classifies addresses', () => {
    expect(classifyIp('::ffff:10.0.0.1')).toBe('private');
    expect(classifyIp('169.254.169.254')).toBe('forbidden');
    expect(classifyIp('127.8.8.8')).toBe('loopback');
    expect(classifyIp('8.8.8.8')).toBe('public');
  });
  it('rejects schemes other than http and ws', () => expect(() => originOf('file:///etc/passwd')).toThrow());
  it('requires the origin to be allowed', async () => {
    await expect(resolveAllowed('other.test', 80, policy(['site.test:80']), async () => ['8.8.8.8'])).rejects.toThrow('允許清單');
  });
  it('refuses a rebinding answer and returns the validated address', async () => {
    await expect(resolveAllowed('site.test', 80, policy(['site.test:80']), async () => ['8.8.8.8', '127.0.0.1'])).rejects.toThrow('loopback');
    await expect(resolveAllowed('site.test', 80, policy(['site.test:80']), async () => ['8.8.4.4'])).resolves.toBe('8.8.4.4');
  });
  it('permits loopback only for the server VisualGuard started', async () => {
    const own = policy(['127.0.0.1:5000', 'api.test:80'], { loopbackOrigins: ['127.0.0.1:5000'] });
    await expect(resolveAllowed('127.0.0.1', 5000, own)).resolves.toBe('127.0.0.1');
    await expect(resolveAllowed('api.test', 80, own, async () => ['127.0.0.1'])).rejects.toThrow('loopback');
  });
  it('never allows cloud metadata, even with every opt-in', async () => {
    await expect(resolveAllowed('169.254.169.254', 80, policy(['169.254.169.254:80'], { allowLoopback: true, allowPrivate: true }))).rejects.toThrow('forbidden');
  });
});

describe.each(['chromium', 'firefox', 'webkit'] as const)('browser traffic in %s (security, offline)', browserName => {
  it('cannot reach anything but the target, including via redirects', async () => {
    let secretHits = 0;
    const secret = http.createServer((_req, res) => { secretHits++; res.end('internal'); });
    const secretPort = await listen(secret);
    const site = http.createServer((req, res) => {
      if (req.url === '/redirect') { res.writeHead(302, { location: `http://127.0.0.1:${secretPort}/admin` }); return res.end(); }
      res.setHeader('content-type', 'text/html');
      res.end(`<img src="http://127.0.0.1:${secretPort}/a.png"><img src="http://localhost:${secretPort}/b.png"><img src="http://cdn.example.com/x.png"><script src="https://fonts.example.com/f.js"></script>ok`);
    });
    const sitePort = await listen(site);
    const proxy = await startProxy(policy([`127.0.0.1:${sitePort}`], { allowLoopback: true }));
    const browser = await launch(browserName, proxy.url);
    try {
      const page = await (await newContext(browser, { name: 't', width: 800, height: 600 })).newPage();
      await page.goto(`http://127.0.0.1:${sitePort}/`);
      expect(await page.textContent('body')).toContain('ok');
      const redirected = await page.goto(`http://127.0.0.1:${sitePort}/redirect`).catch(() => null);
      expect(redirected?.status() ?? 403).toBe(403);
      expect(secretHits).toBe(0);
      const blocked = [...proxy.blocked.keys()].join(' ');
      expect(blocked).toContain('cdn.example.com');
      expect(blocked).toContain('fonts.example.com');
    } finally {
      await browser.close(); await proxy.close();
      site.closeAllConnections(); site.close(); secret.closeAllConnections(); secret.close();
    }
  }, 60000);
});

describe('static server (security)', () => {
  it('stays inside the root and hides dot files', async () => {
    const root = path.join(work, 'site');
    await mkdir(path.join(root, 'sub'), { recursive: true });
    await writeFile(path.join(root, 'index.html'), 'x'); await writeFile(path.join(root, '.env'), 'SECRET'); await writeFile(path.join(work, 'outside.txt'), 'no');
    expect(await safeResolve(root, '/')).toContain('index.html');
    for (const attack of ['/../outside.txt', '/%2e%2e/outside.txt', '/sub/..%5c..%5coutside.txt', '/.env', '/C:/Windows/win.ini', '/index.html::$DATA', '/%00'])
      expect(await safeResolve(root, attack), attack).toBeNull();
  });
});

describe('visual regression', () => {
  const png = async (name: string, w: number, h: number, dot?: [number, number]) => {
    const image = new PNG({ width: w, height: h });
    image.data.fill(255);
    if (dot) for (let y = dot[1]; y < dot[1] + 20; y++) for (let x = dot[0]; x < dot[0] + 20; x++) image.data.set([0, 0, 0, 255], (y * w + x) * 4);
    const file = path.join(work, name);
    await writeFile(file, PNG.sync.write(image));
    return file;
  };
  it('reports nothing for identical images', async () => {
    const a = await png('a.png', 200, 100);
    expect((await diffImages(a, a, path.join(work, 'd0.png'), 0.1)).diffPixels).toBe(0);
  });
  it('locates the changed region, and a mask removes it', async () => {
    const a = await png('a1.png', 200, 100), b = await png('b1.png', 200, 100, [100, 40]);
    const result = await diffImages(a, b, path.join(work, 'd1.png'), 0.1);
    expect(result.diffPixels).toBe(400);
    expect(result.regions).toEqual([{ x: 96, y: 32, width: 32, height: 32 }]);
    expect((await diffImages(a, b, path.join(work, 'd2.png'), 0.1, [{ x: 90, y: 30, width: 40, height: 40 }])).diffPixels).toBe(0);
  });
  it('counts a size change as a difference', async () => {
    const a = await png('a2.png', 200, 100), b = await png('b2.png', 200, 140);
    expect((await diffImages(a, b, path.join(work, 'd3.png'), 0.1)).diffPixels).toBe(200 * 40);
  });
});

describe('safe crawling and start scripts (security)', () => {
  const origin = 'http://127.0.0.1:1/';
  it('skips external, download and destructive links', () => {
    expect(toRoute('/about?x=1#top', origin)).toBe('/about?x=1');
    expect(toRoute('#/users', origin)).toBe('/#/users');
    for (const href of ['https://example.com/', '/logout', '/users/1/delete', '/file.zip', 'javascript:void(0)', 'mailto:a@b.c']) expect(toRoute(href, origin), href).toBeNull();
    expect(toRoute('/account', origin, '登出')).toBeNull();
    expect(toRoute('/border-styles', origin)).toBe('/border-styles');
  });
  it('rejects script names that could carry shell syntax', async () => {
    await expect(startApp({ cwd: work, script: 'dev & calc', url: 'http://127.0.0.1:1/', npmCli: 'x' }, 1000)).rejects.toThrow('不合法');
  });
  it('runs an approved npm script and stops it afterwards', async () => {
    // Windows installs npm beside node; POSIX installs put it under ../lib.
    const npmCli = [path.join(path.dirname(process.execPath), 'node_modules'), path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules')]
      .map(modules => path.join(modules, 'npm', 'bin', 'npm-cli.js')).find(existsSync)!;
    const probe = http.createServer(); const port = await listen(probe); probe.close();
    const app = path.join(work, 'app');
    await mkdir(app, { recursive: true });
    await writeFile(path.join(app, 'server.cjs'), `require('http').createServer((q,r)=>r.end('up')).listen(${port},'127.0.0.1')`);
    await writeFile(path.join(app, 'package.json'), JSON.stringify({ scripts: { serve: 'node server.cjs' } }));
    const stop = await startApp({ cwd: app, script: 'serve', url: `http://127.0.0.1:${port}/`, npmCli }, 30000);
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe('up');
    stop();
    await new Promise(r => setTimeout(r, 500));
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
  }, 60000);
});

describe('parallel scheduling', () => {
  it('delivers in task order and never exceeds the slot count', async () => {
    const delivered: number[] = [];
    let active = 0, peak = 0;
    await orderedPool(8, 3, async index => {
      peak = Math.max(peak, ++active);
      await new Promise(r => setTimeout(r, (8 - index) * 3));
      active--;
      return index;
    }, value => delivered.push(value));
    expect(delivered).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(peak).toBe(3);
  });
  it('fails the run when a task fails and starts no further tasks', async () => {
    const started: number[] = [];
    await expect(orderedPool(10, 2, async index => {
      started.push(index);
      if (index === 1) throw new Error('boom');
      await new Promise(r => setTimeout(r, 20));
      return index;
    }, () => {})).rejects.toThrow('boom');
    expect(started).toEqual([0, 1]);
  });
});
