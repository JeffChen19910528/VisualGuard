import type { CheckResult, Finding } from '../types.js';

export const RUN_RULES = ['VG-LAY-001', 'VG-LAY-002', 'VG-LAY-003', 'VG-LAY-004', 'VG-LAY-005', 'VG-LAY-006', 'VG-LAY-007', 'VG-LAY-008', 'VG-LAY-009', 'VG-LAY-010',
  'VG-IMG-001', 'VG-IMG-002', 'VG-RSP-001', 'VG-RSP-002', 'VG-RSP-003', 'VG-A11Y-001', 'VG-A11Y-002', 'VG-A11Y-003', 'VG-A11Y-004', 'VG-A11Y-005', 'VG-A11Y-006', 'VG-A11Y-007',
  'VG-RUN-001', 'VG-RUN-002', 'VG-RUN-003', 'VG-RUN-004', 'VG-VIS-001'];

export interface OutcomeContext {
  enabled: Set<string>;
  findings: Finding[];
  notAssessed: Map<string, string>;
  status: string;
  error?: string;
  widestViewport: boolean;
  /** Rules this platform can evaluate; omitted means all of them. */
  applicable?: Set<string>;
}

/** One outcome per rule; only a rule that really ran and found nothing is Passed. */
export function ruleOutcomes({ enabled, findings, notAssessed, status, error, widestViewport, applicable }: OutcomeContext): CheckResult[] {
  const failed = new Set(findings.map(f => f.ruleId));
  return RUN_RULES.map(ruleId => {
    if (!enabled.has(ruleId)) return { ruleId, outcome: 'Skipped', note: '規則已停用' };
    if (failed.has(ruleId)) return { ruleId, outcome: 'Failed' };
    if (applicable && !applicable.has(ruleId)) return { ruleId, outcome: 'Skipped', note: '不適用於此平台' };
    if (ruleId === 'VG-RSP-003' && !widestViewport) return { ruleId, outcome: 'Skipped', note: '斷點檢查只在最寬解析度執行' };
    if (status === 'LoadFailed' && ruleId !== 'VG-RUN-001') return { ruleId, outcome: 'Blocked', note: '頁面載入失敗' };
    if (status === 'Error') return { ruleId, outcome: 'NotAssessed', note: error };
    if (notAssessed.has(ruleId)) return { ruleId, outcome: 'NotAssessed', note: notAssessed.get(ruleId) };
    return { ruleId, outcome: 'Passed' };
  });
}
