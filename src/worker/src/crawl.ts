import { launch, newContext } from './browser.js';
import { DESTRUCTIVE } from './safety.js';
import type { Emit, Job } from './types.js';

/** Normalises a link to a same-origin route, or null when it must not be followed. */
export function toRoute(href: string, origin: string, label = ''): string | null {
  let url: URL;
  try { url = new URL(href, origin); } catch { return null; }
  if (url.origin !== new URL(origin).origin) return null;
  if (/\.(png|jpe?g|gif|svg|webp|pdf|zip|exe|msi|mp4|mp3|css|js|json|xml|docx?|xlsx?)$/i.test(url.pathname)) return null;
  if (DESTRUCTIVE.test(decodeURIComponent(url.pathname + url.search)) || DESTRUCTIVE.test(label)) return null;
  const hash = url.hash.startsWith('#/') || url.hash.startsWith('#!/') ? url.hash : '';
  return url.pathname + url.search + hash;
}

export async function crawl(job: Job, origin: string, proxyUrl: string, emit: Emit): Promise<void> {
  const maxPages = job.crawl?.maxPages ?? 50, maxDepth = job.crawl?.maxDepth ?? 3, timeout = job.timeoutMs ?? 30000;
  const start = toRoute(origin, origin) ?? '/';
  const queue: { route: string; depth: number; source: string }[] = [{ route: start, depth: 0, source: 'crawl' }, ...(job.routes ?? []).map(route => ({ route, depth: 0, source: 'seed' }))];
  const seen = new Set(queue.map(q => q.route));
  const variants = new Map<string, number>();
  const browserName = job.browsers?.[0] ?? 'chromium';
  const browser = await launch(browserName, proxyUrl);
  try {
    const context = await newContext(browser, { name: 'crawl', width: 1366, height: 900 }, job.storageStatePath);
    const page = await context.newPage();
    page.on('dialog', d => void d.dismiss().catch(() => {}));
    let visited = 0;
    // A read index instead of shift(), which would move the whole queue on every page.
    while (visited < queue.length && visited < maxPages) {
      const item = queue[visited];
      visited++;
      emit({ type: 'progress', done: visited - 1, total: Math.min(maxPages, queue.length), message: item.route });
      try {
        const response = await page.goto(new URL(item.route, origin).href, { waitUntil: 'load', timeout });
        await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
        const status = response?.status() ?? 200;
        emit({ type: 'route', route: item.route, title: (await page.title()).slice(0, 200), httpStatus: status, ok: status < 400, error: status < 400 ? null : `HTTP ${status}`, source: item.source, depth: item.depth });
        if (status >= 400 || item.depth >= maxDepth) continue;
        const links = await page.$$eval('a[href], area[href]', els => els.map(e => ({ href: e.getAttribute('href') ?? '', label: (e.textContent ?? '').trim().slice(0, 40), download: e.hasAttribute('download') })));
        const base = page.url();
        for (const link of links) {
          if (link.download) continue;
          let absolute: string;
          try { absolute = new URL(link.href, base).href; } catch { continue; }
          const route = toRoute(absolute, origin, link.label);
          if (!route || seen.has(route)) continue;
          const pathname = route.split(/[?#]/)[0];
          if (route.includes('?')) { const n = variants.get(pathname) ?? 0; if (n >= 3) continue; variants.set(pathname, n + 1); }
          seen.add(route);
          queue.push({ route, depth: item.depth + 1, source: 'crawl' });
        }
      } catch (error) {
        emit({ type: 'route', route: item.route, title: '', httpStatus: null, ok: false, error: String(error).split('\n')[0].slice(0, 300), source: item.source, depth: item.depth });
      }
    }
    if (queue.length > visited) emit({ type: 'log', message: `已達頁面上限 ${maxPages}，仍有 ${queue.length - visited} 個路由未訪問` });
  } finally { await browser.close(); }
}
