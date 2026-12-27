import type { Page } from 'playwright';
import { DESTRUCTIVE } from '../safety.js';

/** Opens harmless disclosure controls so that errors behind them surface. */
export async function explore(page: Page, errors: string[]): Promise<{ clicked: number; errors: string[] }> {
  const before = errors.length;
  const url = page.url();
  let clicked = 0;
  const targets = page.locator('summary, [role=tab], button[aria-expanded], button[aria-controls]');
  const count = Math.min(await targets.count(), 10);
  for (let i = 0; i < count; i++) {
    const target = targets.nth(i);
    const safe = await target.evaluate((el, pattern) => {
      const label = `${el.textContent} ${el.getAttribute('aria-label') ?? ''} ${el.id} ${el.className}`;
      return !el.closest('form') && !el.closest('a[href]') && !new RegExp(pattern, 'i').test(label);
    }, DESTRUCTIVE.source).catch(() => false);
    if (!safe) continue;
    try { await target.click({ timeout: 1000 }); clicked++; } catch { /* not clickable: obstruction is covered by VG-LAY-004 */ }
    if (page.url() !== url) break;
  }
  await page.waitForTimeout(100);
  return { clicked, errors: errors.slice(before) };
}
