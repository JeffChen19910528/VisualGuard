import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';

const token = () => readFileSync(path.join(process.env.VG_DATA!, 'api-token'), 'utf8').trim();
const problems: string[] = [];
const external: string[] = [];

test.describe.configure({ mode: 'serial' });
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext()).newPage();
  page.on('pageerror', e => problems.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/401|Failed to load resource/.test(m.text())) problems.push(m.text()); });
  page.on('request', r => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.hostname !== '127.0.0.1') external.push(r.url()); });
});

async function finished() {
  await expect(page.getByTestId('run-status')).toHaveText(/完成|失敗|取消/, { timeout: 180000 });
}
const nav = (name: string) => page.getByRole('navigation', { name: '主要導覽' }).getByRole('link', { name, exact: true }).click();
const pickProject = async () => {
  await page.getByRole('combobox', { name: '選擇專案' }).click();
  await page.getByTitle('UI 驗收', { exact: true }).click();
};

test('without the token the API is refused and the UI says so', async () => {
  await page.goto('/');
  await expect(page.getByText('未授權')).toBeVisible();
});

test('empty dashboard shows real zeros', async () => {
  await page.goto(`/?token=${token()}`);
  await expect(page.getByText('尚未建立專案')).toBeVisible();
  await expect(page.locator('.ant-statistic').filter({ hasText: '專案總數' })).toContainText('0');
});

test('create a project with form validation', async () => {
  await nav('專案管理');
  await page.getByRole('button', { name: '新增專案' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /儲\s*存/ }).click();
  await expect(dialog.getByText('請輸入 1–100 字的名稱')).toBeVisible();
  await dialog.getByLabel('專案名稱').fill('UI 驗收');
  await dialog.getByLabel('專案資料夾（絕對路徑，唯讀）').fill(process.platform === 'win32' ? 'C:\\Windows' : '/etc');
  await dialog.getByRole('button', { name: /儲\s*存/ }).click();
  await expect(page.getByText('不可使用系統資料夾')).toBeVisible();
  await dialog.getByLabel('專案資料夾（絕對路徑，唯讀）').fill(process.env.VG_SITE!);
  await dialog.getByRole('button', { name: /儲\s*存/ }).click();
  await expect(page.getByRole('link', { name: 'UI 驗收' })).toBeVisible();
});

test('scan the source and discover routes', async () => {
  await nav('專案掃描');
  await pickProject();
  await page.getByRole('button', { name: '開始掃描' }).click();
  await expect(page.getByText('Static HTML')).toBeVisible();
  await nav('路由探索');
  await pickProject();
  await expect(page.getByRole('cell', { name: '/overflow.html', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: '新路由' }).fill('/about.html?manual=1');
  await page.getByRole('button', { name: '手動新增' }).click();
  await expect(page.getByRole('cell', { name: '/about.html?manual=1', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '自動探索' }).click();
  await finished();
  await expect(page.getByText(/發現 \d+ 個路由/)).toBeVisible();
});

test('run a test across three viewports and inspect evidence', async () => {
  await nav('執行測試');
  await pickProject();
  await page.getByRole('button', { name: '開始測試' }).click();
  await finished();
  await expect(page.getByText(/案例 \d+：無缺陷 \d+、有缺陷 \d+、未完成 \d+/)).toBeVisible();
  await page.getByRole('combobox', { name: '比較解析度的路由' }).click();
  await page.getByTitle('/about.html · chromium', { exact: true }).click();
  for (const name of ['Desktop 版面', 'Tablet 版面', 'Mobile 版面']) await expect(page.getByRole('img', { name })).toBeVisible();
  await page.getByRole('button', { name: /詳\s*情/ }).first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('img', { name: '整頁截圖' })).toBeVisible();
  await expect.poll(() => drawer.getByRole('img', { name: '整頁截圖' }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await page.getByRole('button', { name: '全部設為 Baseline' }).click();
  await page.getByRole('button', { name: /建\s*立/ }).click();
  await expect(page).toHaveURL(/baselines/);
  await expect(page.getByRole('cell', { name: '使用中' }).first()).toBeVisible();
});

test('manage an issue', async () => {
  await nav('問題管理');
  await page.getByRole('searchbox', { name: '搜尋表格' }).fill('整頁水平溢出');
  await page.getByRole('link', { name: '整頁水平溢出' }).first().click();
  await expect(page.getByText('修正建議：')).toBeVisible();
  await page.getByRole('button', { name: '忽略問題' }).click();
  await expect(page.locator('.ant-select-selection-item', { hasText: '接受風險' })).toBeVisible();
  await page.getByRole('textbox', { name: '問題備註' }).fill('已知限制');
  await page.getByRole('button', { name: '儲存備註' }).click();
  await page.reload();
  await expect(page.getByRole('textbox', { name: '問題備註' })).toHaveValue('已知限制');
  await page.getByRole('button', { name: '重新驗證' }).click();
  await finished();
});

test('visual regression finds a change and shows it', async () => {
  const file = path.join(process.env.VG_SITE!, 'about.html');
  writeFileSync(file, readFileSync(file, 'utf8').replace('這一頁沒有刻意加入任何問題。', '內容改變了，應該出現視覺差異。'));
  await nav('執行測試');
  await pickProject();
  await page.getByRole('button', { name: '開始測試' }).click();
  await finished();
  await nav('視覺回歸');
  await page.getByRole('searchbox', { name: '搜尋表格' }).fill('Different');
  await page.getByRole('button', { name: '檢視差異' }).first().click();
  const drawer = page.getByRole('dialog');
  for (const name of ['Baseline 截圖', '本次截圖', '差異圖']) await expect(drawer.getByRole('img', { name })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});

test('history comparison and report export', async () => {
  await nav('測試紀錄');
  const boxes = page.getByRole('row').filter({ hasText: '測試' }).locator('input[type=checkbox]:enabled');
  await expect(boxes.first()).toBeVisible();
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.getByRole('button', { name: '比較所選兩次' }).click();
  await expect(page.getByText(/持續存在：\d+/)).toBeVisible();
  await nav('報告');
  await page.getByRole('combobox', { name: /專案/ }).click();
  await page.getByTitle('UI 驗收', { exact: true }).click();
  await page.getByRole('button', { name: '產生報告' }).click();
  const link = page.getByRole('link', { name: /下\s*載/ }).first();
  await expect(link).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  expect(readFileSync(await download.path(), 'utf8')).toContain('UI 驗收');
});

test('settings, rules, backup and diagnostics', async () => {
  await nav('系統設定');
  await page.getByRole('button', { name: '儲存設定' }).click();
  await expect(page.getByText('設定已儲存')).toBeVisible();
  await page.getByRole('tab', { name: '規則' }).click();
  await page.getByRole('searchbox', { name: '搜尋表格' }).fill('VG-LAY-010');
  await page.getByRole('switch', { name: '啟用 VG-LAY-010' }).click();
  await expect(page.getByText('規則已更新')).toBeVisible();
  await page.getByRole('tab', { name: '備份與還原' }).click();
  await page.getByRole('button', { name: '建立備份' }).click();
  await expect(page.getByRole('cell', { name: /backup-.*\.zip/ })).toBeVisible();
  await nav('系統診斷');
  await expect(page.getByRole('cell', { name: '瀏覽器 webkit' })).toBeVisible({ timeout: 90000 });
});

test('every page renders without errors, with no critical accessibility violations', async () => {
  const violations: string[] = [];
  for (const url of ['/', '/projects', '/projects/1', '/scanner/1', '/routes/1', '/runner/1', '/runs/2', '/history', '/issues', '/issues/1', '/visual', '/baselines', '/reports', '/settings', '/diagnostics']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 3 })).toBeVisible();
    await expect(page.locator('.ant-spin')).toHaveCount(0, { timeout: 60000 });
    await expect(page.locator('.ant-alert-error')).toHaveCount(0);
    const axe = await new AxeBuilder({ page }).analyze();
    violations.push(...axe.violations.filter(v => v.impact === 'critical').map(v => `${url} ${v.id}: ${v.nodes[0]?.target}`));
  }
  expect([...new Set(violations)]).toEqual([]);
});

test('switching to English translates every page, stored results and reports, and back again', async () => {
  await page.goto('/');
  await page.getByRole('radiogroup', { name: 'Language / 語言' }).getByText('English').click();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  // Everything the product wrote must be English; what the user typed and the picker's own names stay.
  // The tested site's own page titles are its content, not ours.
  const site = path.join(import.meta.dirname, '..', '..', 'fixtures', 'demo-site');
  const titles = readdirSync(site).filter(f => f.endsWith('.html')).map(f => readFileSync(path.join(site, f), 'utf8').match(/<title>([^<]+)<\/title>/)?.[1] ?? '').filter(Boolean);
  const keep = ['UI 驗收', '繁體中文', ...titles];
  const leftovers = (text: string) => [...new Set(keep.reduce((rest, own) => rest.replaceAll(own, ''), text).match(/[^\n]*[\u3400-\u9fff][^\n]*/g) ?? [])];
  const found: string[] = [];
  for (const url of ['/', '/projects', '/projects/1', '/scanner/1', '/routes/1', '/runner/1', '/runs/2', '/history', '/issues', '/issues/1', '/visual', '/baselines', '/reports', '/settings', '/diagnostics']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 3 })).toBeVisible();
    await expect(page.locator('.ant-spin')).toHaveCount(0, { timeout: 90000 });
    found.push(...leftovers(await page.locator('body').innerText()).map(line => `${url}: ${line}`));
  }
  expect(found).toEqual([]);

  const report = await page.evaluate(async () => {
    const call = (url: string, body?: unknown) => fetch(url, { method: body ? 'POST' : 'GET', headers: { 'X-VisualGuard': '1', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const created = await (await call('/api/reports', { type: 'quality', format: 'md', projectId: 1 })).json();
    return (await call(`/api/reports/${created.id}/download`)).text();
  });
  expect(report).toContain('Project quality report');
  // The measurements column quotes the tested page's HTML, which is evidence and stays as captured.
  expect(leftovers(report.replace(/\| \{&quot;.*?\} \|/g, '|'))).toEqual([]);

  await page.goto('/');
  await page.getByRole('radiogroup', { name: 'Language / 語言' }).getByText('繁體中文').click();
  await expect(page.getByRole('navigation', { name: '主要導覽' })).toBeVisible();
});

test('offline: nothing left this machine', async () => {
  const log = JSON.parse(readFileSync(process.env.VG_NETLOG!, 'utf8').replace(/^\uFEFF/, ''));
  console.log(`netwatch: ${log.samples} samples, up to ${log.maxProcesses} processes (${log.processes}), external=${JSON.stringify(log.external)}`);
  expect(log.processes.join(' ')).toMatch(/node/i);
  expect(log.processes.join(' ')).toMatch(/chrome|headless/i);
  expect(log.external).toEqual([]);
  expect(external).toEqual([]);
  expect(problems).toEqual([]);
});
