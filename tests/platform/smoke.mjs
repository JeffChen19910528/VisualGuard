// Runs one fixture app through the built worker and checks that its deliberate defects are found.
// Usage: node tests/platform/smoke.mjs <windows|electron|android|ios> [device]
// Build the fixture first (see README). Android needs a running emulator, iOS a booted simulator and Appium.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', '..');
const fixture = (...parts) => path.join(root, 'fixtures', ...parts);
const [platform, device] = process.argv.slice(2);
const mobile = { routes: ['/', '/Details', '/Crash'], viewports: [['Device', 412, 915]], rules: ['VG-A11Y-001', 'VG-A11Y-002', 'VG-LAY-003', 'VG-LAY-007', 'VG-RUN-002'] };
const targets = {
  windows: { app: { path: fixture('windows-app', 'bin', 'Debug', 'net10.0-windows', 'DemoApp.exe') }, routes: ['/', '/Details', '/Crash'],
    viewports: [['Window', 1280, 800], ['Small', 800, 600]], rules: ['VG-A11Y-001', 'VG-A11Y-002', 'VG-LAY-002', 'VG-LAY-003', 'VG-RUN-002'] },
  electron: { app: { path: fixture('electron-app') }, routes: ['/', '/Details'], viewports: [['Window', 1280, 800], ['Narrow', 800, 600]],
    rules: ['VG-A11Y-001', 'VG-LAY-001', 'VG-LAY-002', 'VG-LAY-003'] },
  android: { app: { id: 'org.visualguard.demo', path: fixture('android-app', 'demo.apk') }, ...mobile },
  ios: { app: { id: 'org.visualguard.demo', path: fixture('ios-app', 'VisualGuardDemo.app') }, ...mobile },
};
const target = targets[platform];
if (!target) { console.error(`usage: smoke.mjs <${Object.keys(targets).join('|')}> [device]`); process.exit(2); }

const out = mkdtempSync(path.join(tmpdir(), 'vg-smoke-'));
const job = { type: 'test', platform, app: { ...target.app, device }, outDir: out, routes: target.routes,
  viewports: target.viewports.map(([name, width, height]) => ({ name, width, height, dpr: 1 })), policy: { allowedOrigins: [] } };
writeFileSync(path.join(out, 'job.json'), JSON.stringify(job));
const worker = spawnSync(process.execPath, [path.join(root, 'src', 'worker', 'dist', 'main.js'), path.join(out, 'job.json')], { encoding: 'utf8', timeout: 900000, maxBuffer: 64 * 1024 * 1024 });
const events = (worker.stdout ?? '').split('\n').filter(Boolean).map(line => JSON.parse(line));
const cases = events.filter(e => e.type === 'testcase');
for (const c of cases) console.log(c.route, c.viewport.name, c.status, c.error ?? '', [...new Set(c.findings.map(f => f.ruleId))].join(','));
for (const e of events) if (!['testcase', 'progress', 'done'].includes(e.type)) console.log(JSON.stringify(e));

const problems = [];
if (cases.length !== target.routes.length * target.viewports.length) problems.push(`expected ${target.routes.length * target.viewports.length} cases, got ${cases.length}`);
const found = new Set(cases.flatMap(c => c.findings.map(f => f.ruleId)));
for (const rule of target.rules) if (!found.has(rule)) problems.push(`${rule} was not detected`);
for (const c of cases.filter(c => c.route !== '/Crash')) if (c.status !== 'Completed') problems.push(`${c.route} ${c.viewport.name}: ${c.status}`);
if (worker.status !== 0) problems.push(`worker exit ${worker.status}: ${(worker.stderr ?? '').slice(-500)}`);
console.log(problems.length ? `FAIL\n${problems.join('\n')}` : `PASS ${platform}`);
process.exit(problems.length ? 1 : 0);
