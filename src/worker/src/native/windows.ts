import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Viewport } from '../types.js';
import { sleep, type AppDriver } from './driver.js';
import type { Screen, UiNode } from './tree.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/uia.ps1', import.meta.url));
const INPUTS = new Set(['Edit', 'ComboBox', 'Slider', 'Spinner']);
const CONTROLS = new Set([...INPUTS, 'Button', 'CheckBox', 'RadioButton', 'Hyperlink', 'MenuItem', 'TabItem', 'SplitButton']);

interface Raw { role: string; id: string; name: string; rect: UiNode['rect']; scrollable: boolean; offscreen: boolean; ref: string; children?: Raw[] | Raw }

function uia(args: string[]): Promise<any> {
  return new Promise((done, fail) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, ...args],
      { maxBuffer: 32 * 1024 * 1024, timeout: 60000, encoding: 'utf8', windowsHide: true },
      (error, stdout, stderr) => {
        if (error) return fail(new Error(`UI Automation 失敗：${(stderr || error.message).split('\n')[0].trim()}`));
        try { done(JSON.parse(stdout.trim().split('\n').pop()!)); } catch { fail(new Error('UI Automation 回傳格式錯誤')); }
      });
  });
}

function toNode(raw: Raw): UiNode {
  const children = raw.children ? (Array.isArray(raw.children) ? raw.children : [raw.children]) : [];
  // A combo box or spinner is one control; its inner parts would otherwise be reported as overlapping it.
  const composite = raw.role === 'ComboBox' || raw.role === 'Spinner' || raw.role === 'Slider';
  return {
    role: raw.role, id: raw.id ?? '', name: raw.name ?? '', rect: raw.rect, scrollable: raw.scrollable, ref: raw.ref,
    interactive: CONTROLS.has(raw.role) && !(raw.offscreen && raw.rect.width === 0), input: INPUTS.has(raw.role),
    children: composite ? [] : children.map(toNode),
  };
}

export function windowsDriver(app: { path: string; args?: string[] }): AppDriver {
  if (process.platform !== 'win32') throw new Error('Windows 桌面程式只能在 Windows 上測試');
  let child: ChildProcess | undefined;
  let exit: string | undefined;
  let closing = false;
  const close = async () => {
    closing = true;
    if (child?.pid && child.exitCode === null) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    child = undefined;
  };
  const pid = () => String(child!.pid);

  return {
    version: process.platform,
    async open(viewport: Viewport) {
      await close();
      exit = undefined; closing = false;
      const started = spawn(app.path, app.args ?? [], { cwd: path.dirname(app.path), stdio: 'ignore', shell: false });
      child = started;
      started.on('exit', code => { if (!closing && child === started) exit = `程式已結束（exit ${code}）`; });
      await new Promise<void>((done, fail) => { started.once('spawn', done); started.once('error', fail); });
      await sleep(800);
      await uia(['-Action', 'resize', '-TargetPid', pid(), '-Width', String(viewport.width), '-Height', String(viewport.height)]);
    },
    async snapshot(screenshot): Promise<Screen> {
      const data = await uia(['-Action', 'snapshot', '-TargetPid', pid(), '-Out', screenshot]);
      return { root: toNode(data.root), width: data.width, height: data.height, minTouch: 0, volatile: [] };
    },
    async activate(node) { await uia(['-Action', 'activate', '-TargetPid', pid(), '-Ref', node.ref ?? '']); },
    async crash() { await sleep(100); return exit; },
    close,
    dispose: close,
  };
}
