import type { CaseEvent, Viewport } from './types.js';

export interface ViewportCase { viewport: Viewport; names: string[]; event: CaseEvent }

/** Flags controls that exist on the widest layout but vanish on a narrower one without a menu toggle. */
export function compareViewports(items: ViewportCase[]): void {
  const usable = items.filter(i => i.event.status === 'Completed');
  const widest = usable.reduce<ViewportCase | undefined>((best, i) => (best && best.viewport.width >= i.viewport.width ? best : i), undefined);
  for (const item of items) {
    const check = item.event.checks.find(c => c.ruleId === 'VG-RSP-001');
    if (!check || check.outcome === 'Skipped' || item.event.status !== 'Completed') continue;
    if (usable.length < 2) { check.outcome = 'NotAssessed'; check.note = '需要至少兩個成功的解析度才能比較'; continue; }
    if (!widest || item === widest) continue;
    const present = new Set(item.names);
    const missing = widest.names.filter(n => !present.has(n));
    // A menu toggle on the narrow layout is the usual, intended way to hide controls.
    const hasToggle = item.names.some(n => /menu|選單|导航|導覽|☰/i.test(n));
    if (!missing.length || hasToggle) continue;
    check.outcome = 'Failed';
    item.event.findings.push({ ruleId: 'VG-RSP-001', confidence: 'Low', confidenceReason: '與最寬解析度比較控制項清單；隱藏可能是刻意設計', source: 'DOM Rule',
      message: `相較 ${widest.viewport.name}，有 ${missing.length} 個控制項在此解析度消失且找不到選單按鈕`, measurements: { missing: missing.slice(0, 15) }, screenshot: item.event.screenshot });
  }
}
