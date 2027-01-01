import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from 'playwright';
import type { Finding } from '../types.js';

export function axeRule(id: string): string {
  if (id === 'color-contrast') return 'VG-A11Y-004';
  if (['image-alt', 'input-image-alt', 'role-img-alt', 'svg-img-alt', 'area-alt'].includes(id)) return 'VG-A11Y-003';
  if (['label', 'select-name', 'form-field-multiple-labels', 'label-title-only'].includes(id)) return 'VG-A11Y-002';
  if (/-name$/.test(id)) return 'VG-A11Y-001';
  return 'VG-A11Y-005';
}

// Critical is reserved for blocked core use, so axe findings top out at High.
const IMPACT: Record<string, Finding['severity']> = { critical: 'High', serious: 'High', moderate: 'Medium', minor: 'Low' };

export async function axeCheck(page: Page, legacy = false): Promise<{ findings: Finding[]; contrastUnknown: boolean }> {
  // Electron cannot open the extra page axe uses to finalise results, hence legacy mode there.
  const axe = await new AxeBuilder({ page }).setLegacyMode(legacy).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  const findings: Finding[] = [];
  const nodes = axe.violations.flatMap(violation => violation.nodes.slice(0, 10).map(node => ({ violation, node, selector: node.target.flat().join(' ') })));
  // Measured a batch at a time: overlapping the round trips without flooding the page.
  const boxes: ({ x: number; y: number; width: number; height: number } | null)[] = [];
  for (let i = 0; i < nodes.length; i += 8)
    boxes.push(...await Promise.all(nodes.slice(i, i + 8).map(n => page.locator(n.selector).first().boundingBox({ timeout: 500 }).catch(() => null))));
  for (const [index, { violation, node, selector }] of nodes.entries()) {
    const box = boxes[index];
    findings.push({ ruleId: axeRule(violation.id), severity: IMPACT[violation.impact ?? 'moderate'], confidence: 'High', confidenceReason: `axe-core 規則 ${violation.id} 判定違規`, source: 'axe-core',
      selector, message: violation.help, box: box ?? undefined, measurements: { axeRule: violation.id, summary: node.failureSummary, html: node.html.replace(/value="[^"]*"/g, 'value="[redacted]"').slice(0, 300), helpUrl: violation.helpUrl } });
  }
  return { findings, contrastUnknown: axe.incomplete.some(i => i.id === 'color-contrast') && !findings.some(f => f.ruleId === 'VG-A11Y-004') };
}
