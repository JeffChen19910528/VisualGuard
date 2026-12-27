import type { Page } from 'playwright';
import type { Finding, Viewport } from '../types.js';

/** Looks for horizontal overflow 1px either side of each width media query the page declares. */
export async function breakpointCheck(page: Page, viewport: Viewport, tested: number[], shot: string): Promise<{ finding?: Finding; note?: string }> {
  const declared = await page.evaluate(() => {
    const widths = new Set<number>();
    let unreadable = 0;
    const walk = (rules: CSSRuleList) => {
      for (const rule of Array.from(rules)) {
        const media = (rule as CSSMediaRule).media?.mediaText;
        for (const m of (media ?? '').matchAll(/(?:min|max)-width\s*:\s*([\d.]+)(px|em|rem)/g)) widths.add(Math.round(Number(m[1]) * (m[2] === 'px' ? 1 : 16)));
        const nested = (rule as CSSGroupingRule).cssRules;
        if (nested) walk(nested);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) { try { walk(sheet.cssRules); } catch { unreadable++; } }
    return { widths: [...widths].filter(w => w >= 321 && w <= 1920).sort((a, b) => a - b), unreadable };
  });
  if (!declared.widths.length) return { note: declared.unreadable ? '樣式表無法讀取' : '頁面沒有寬度 media query，沒有斷點可測' };
  const widths = [...new Set(declared.widths.slice(0, 6).flatMap(w => [w - 1, w + 1]))].filter(w => !tested.includes(w));
  const overflowing: { width: number; scrollWidth: number }[] = [];
  let captured: string | undefined;
  for (const width of widths) {
    await page.setViewportSize({ width, height: viewport.height });
    await page.waitForTimeout(80);
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const client = await page.evaluate(() => document.documentElement.clientWidth);
    if (scrollWidth <= client + 1) continue;
    overflowing.push({ width, scrollWidth });
    if (!captured) { await page.screenshot({ path: shot }); captured = shot; }
  }
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  if (!overflowing.length) return declared.unreadable ? { note: '部分樣式表無法讀取' } : {};
  return { finding: { ruleId: 'VG-RSP-003', confidence: 'High', confidenceReason: '在 media query 斷點前後 1px 實際量測到水平捲動', source: 'DOM Rule', screenshot: captured,
    message: `斷點附近出現水平溢出：寬度 ${overflowing.map(o => o.width).join('、')}px`, measurements: { breakpoints: declared.widths.slice(0, 6), overflowing } } };
}
