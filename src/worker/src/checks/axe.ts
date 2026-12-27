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
  for (const violation of axe.violations) for (const node of violation.nodes.slice(0, 10)) {
    const selector = node.target.flat().join(' ');
    const box = await page.locator(selector).first().boundingBox({ timeout: 500 }).catch(() => null);
    findings.push({ ruleId: axeRule(violation.id), severity: IMPACT[violation.impact ?? 'moderate'], confidence: 'High', confidenceReason: `axe-core 規則 ${violation.id} 判定違規`, source: 'axe-core',
      selector, message: violation.help, box: box ?? undefined, measurements: { axeRule: violation.id, summary: node.failureSummary, html: node.html.replace(/value="[^"]*"/g, 'value="[redacted]"').slice(0, 300), helpUrl: violation.helpUrl } });
  }
  return { findings, contrastUnknown: axe.incomplete.some(i => i.id === 'color-contrast') && !findings.some(f => f.ruleId === 'VG-A11Y-004') };
}
