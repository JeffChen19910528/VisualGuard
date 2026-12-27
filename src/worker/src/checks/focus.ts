import type { Page } from 'playwright';
import type { Finding } from '../types.js';

export async function focusCheck(page: Page): Promise<Finding[]> {
  const found: Finding[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const look = () => { const s = getComputedStyle(el); return [s.outlineStyle, s.outlineWidth, s.boxShadow, s.borderColor, s.backgroundColor, s.color, s.textDecorationLine].join('|'); };
      const s = getComputedStyle(el);
      const outlined = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
      const focused = look(); el.blur(); const blurred = look(); el.focus({ preventScroll: true });
      const r = el.getBoundingClientRect();
      const id = el.id ? '#' + CSS.escape(el.id) : el.localName + (el.textContent ? `:${el.textContent.trim().slice(0, 20)}` : '');
      return { id, selector: el.id ? '#' + CSS.escape(el.id) : el.localName, visible: outlined || focused !== blurred, box: { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height } };
    });
    if (!info) continue;
    if (seen.has(info.id)) break;
    seen.add(info.id);
    if (!info.visible) found.push({ ruleId: 'VG-A11Y-007', confidence: 'Medium', confidenceReason: '以 Tab 聚焦後外框與主要樣式沒有變化（未檢查虛擬元素）', source: 'DOM Rule', selector: info.selector, box: info.box, message: '鍵盤焦點沒有可見指示' });
  }
  return found;
}
