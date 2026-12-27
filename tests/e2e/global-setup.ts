import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', '..');

/** Starts the installed product with the real scripts, on a throwaway data folder. */
export default async function setup() {
  const data = mkdtempSync(path.join(tmpdir(), 'vg-e2e-data-'));
  const site = mkdtempSync(path.join(tmpdir(), 'vg-e2e-site-'));
  cpSync(path.join(root, 'fixtures', 'demo-site'), site, { recursive: true });
  const env = { ...process.env, VISUALGUARD_DATA: data };
  const windows = process.platform === 'win32';
  const script = (name: 'start' | 'stop', ...args: string[]) => {
    const file = path.join(root, 'scripts', `${name}.${windows ? 'ps1' : 'sh'}`);
    execFileSync(windows ? 'powershell' : 'bash', [...(windows ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File'] : []), file, ...args], { env, stdio: 'ignore', timeout: 90000 });
  };
  script('start', ...(windows ? ['-Port', '5299', '-NoBrowser'] : ['--port', '5299', '--no-browser']));
  const pid = readFileSync(path.join(data, 'visualguard.pid'), 'utf8').trim().split(' ')[0];
  const netLog = path.join(data, 'netwatch.json');
  const watcher = windows
    ? spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(import.meta.dirname, 'netwatch.ps1'), '-RootPid', pid, '-Out', netLog], { stdio: 'ignore' })
    : spawn(process.execPath, [path.join(import.meta.dirname, 'netwatch-unix.mjs'), pid, netLog], { stdio: 'ignore' });
  process.env.VG_DATA = data;
  process.env.VG_SITE = site;
  process.env.VG_NETLOG = netLog;
  return async () => {
    script('stop');
    watcher.kill();
  };
}
