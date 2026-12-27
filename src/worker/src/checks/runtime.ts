import type { Page } from 'playwright';
import type { Finding } from '../types.js';

export interface RuntimeLog {
  pageErrors: string[];
  redact(text: string): string;
  /** Path or origin+path of a URL, without its query string. */
  clean(url: string): string;
  attach(page: Page): void;
  findings(screenshot: string | undefined): Finding[];
}

/** Collects script errors, console errors and failed same-origin requests while a page is used. */
export function runtimeLog(origin: string): RuntimeLog {
  const targetOrigin = new URL(origin).origin;
  // The static server gets a new port each run, so the target's own origin is dropped: it must not reach issue identity.
  const local = (text: string) => text.replaceAll(targetOrigin, '');
  const clean = (raw: string) => { try { const u = new URL(raw); return local(u.origin + u.pathname); } catch { return raw.slice(0, 200); } };
  const redact = (text: string) => local(text).replace(/(https?:\/\/[^\s?]+)\?[^\s]*/g, '$1?[redacted]').replace(/(bearer|token|password|secret|apikey|api_key)([=: ]+)[^\s&,;]+/gi, '$1$2[redacted]').slice(0, 400);
  const sameOrigin = (raw: string) => { try { return new URL(raw).origin === targetOrigin; } catch { return false; } };
  const pageErrors: string[] = [], consoleErrors: string[] = [], failed = new Map<string, string>();
  const unique = (list: string[]) => [...new Set(list)].slice(0, 10);
  const base = { confidence: 'High', source: 'Browser Runtime' } as const;

  return {
    pageErrors, redact, clean,
    attach(page) {
      page.on('pageerror', e => pageErrors.push(redact(e.message)));
      page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/i.test(m.text())) consoleErrors.push(redact(m.text())); });
      page.on('response', r => { if (r.status() >= 400 && sameOrigin(r.url()) && !r.request().isNavigationRequest() && !/favicon\.ico/.test(r.url())) failed.set(clean(r.url()), `HTTP ${r.status()}`); });
      page.on('requestfailed', r => { if (sameOrigin(r.url()) && !/favicon\.ico/.test(r.url()) && !/abort/i.test(r.failure()?.errorText ?? '')) failed.set(clean(r.url()), r.failure()?.errorText ?? 'failed'); });
      page.on('dialog', d => void d.dismiss().catch(() => {}));
    },
    findings: screenshot => [
      ...unique(pageErrors).map(message => ({ ...base, ruleId: 'VG-RUN-002', confidenceReason: '頁面拋出未捕捉的例外', message: `JavaScript 錯誤：${message}`, measurements: { error: message }, screenshot })),
      ...unique(consoleErrors).map(message => ({ ...base, ruleId: 'VG-RUN-003', confidenceReason: '瀏覽器 Console 出現 error 訊息', message: `Console 錯誤：${message}`, measurements: { console: message }, screenshot })),
      ...[...failed].slice(0, 10).map(([resource, reason]) => ({ ...base, ruleId: 'VG-RUN-004', confidenceReason: '同源資源請求失敗', selector: resource, message: `資源載入失敗（${reason}）：${resource}`, measurements: { resource, reason }, screenshot })),
    ],
  };
}
