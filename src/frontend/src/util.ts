import { lang, t } from './i18n';
export const severities = ['Critical', 'High', 'Medium', 'Low', 'Info'] as const;
export const severityColor: Record<string, string> = { Critical: 'magenta', High: 'red', Medium: 'orange', Low: 'gold', Info: 'blue' };
export const statusLabel: Record<string, string> = {
  New: t('新問題'), Confirmed: t('已確認'), AcceptedRisk: t('接受風險（忽略）'), Fixed: t('已修正'), FalsePositive: t('誤報'), Reopened: t('重新出現'),
  Queued: t('排隊中'), Running: t('執行中'), Completed: t('完成'), CompletedWithErrors: t('完成（含未完成案例）'), Failed: t('失敗'), Cancelled: t('已取消'), Interrupted: t('已中斷'),
  LoadFailed: t('載入失敗'), Error: t('執行錯誤'), NotAssessed: t('未評估'), Blocked: t('受阻'), Skipped: t('略過'), Passed: t('通過'),
  Match: t('相符'), Different: t('有差異'), NoBaseline: t('無 Baseline'), Ok: t('正常'), Unknown: t('未測試'), OK: t('正常'), Warning: t('注意'),
};
export const statusColor: Record<string, string> = {
  Completed: 'green', Passed: 'green', Match: 'green', Ok: 'green', OK: 'green', Fixed: 'green', Running: 'processing', Queued: 'default',
  CompletedWithErrors: 'orange', Warning: 'orange', Reopened: 'volcano', New: 'blue', Confirmed: 'geekblue', Failed: 'red', Error: 'red', LoadFailed: 'red', Different: 'red',
};
export const platformLabel: Record<string, string> = { web: t('網頁'), windows: t('Windows 桌面程式'), electron: t('Electron 桌面程式'), android: 'Android App', ios: 'iOS App' };
/** Window or screen sizes offered for application targets; mirrors the backend defaults. */
export const appViewports: Record<string, { name: string; width: number; height: number; dpr: number; touch: boolean }[]> = {
  windows: [{ name: 'Window', width: 1280, height: 800, dpr: 1, touch: false }, { name: 'Small', width: 800, height: 600, dpr: 1, touch: false }],
  electron: [{ name: 'Window', width: 1280, height: 800, dpr: 1, touch: false }, { name: 'Narrow', width: 800, height: 600, dpr: 1, touch: false }],
  android: [{ name: 'Device', width: 412, height: 915, dpr: 1, touch: true }],
  ios: [{ name: 'Device', width: 412, height: 915, dpr: 1, touch: true }],
};
/** A run that has not finished yet, so its page keeps polling. */
export const isActiveRun = (status: string) => status === 'Queued' || status === 'Running';
export const label = (value: string) => statusLabel[value] ?? value;
export const time = (value?: string | null) => (value ? new Date(value).toLocaleString(lang === 'en' ? 'en-GB' : 'zh-TW', { hour12: false }) : '—');
export const fileUrl = (stored: string) => `/api/files?path=${encodeURIComponent(stored)}`;
export const lines = (text?: string) => (text ?? '').split('\n').map(s => s.trim()).filter(Boolean);

/** Case-insensitive match over every value in a row, including nested objects. */
export function filterRows<T>(rows: T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  return needle ? rows.filter(row => JSON.stringify(row).toLowerCase().includes(needle)) : rows;
}

export function compareValues(a: unknown, b: unknown): number {
  const rank = (v: unknown) => (severities as readonly string[]).indexOf(String(v));
  if (rank(a) >= 0 && rank(b) >= 0) return rank(a) - rank(b);
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a ?? '').localeCompare(String(b ?? ''), 'zh-Hant', { numeric: true });
}
