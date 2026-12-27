import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { MaskRect, Viewport } from '../types.js';
import { sleep, type AppDriver } from './driver.js';
import type { Screen, UiNode } from './tree.js';
import { parseXml, type XmlElement } from './xml.js';

export function findAdb(): string {
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const roots = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT].filter(Boolean) as string[];
  return process.env.VISUALGUARD_ADB || roots.map(r => path.join(r, 'platform-tools', exe)).find(existsSync) || 'adb';
}

const bounds = (value: string): MaskRect => {
  const [x1, y1, x2, y2] = (value.match(/-?\d+/g) ?? ['0', '0', '0', '0']).map(Number);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
};
const label = (e: XmlElement): string => e.attributes.text || e.attributes['content-desc'] || '';
const descendantsLabel = (e: XmlElement): string => e.children.map(c => label(c) || descendantsLabel(c)).filter(Boolean).join(' ');

export function androidNode(e: XmlElement): UiNode {
  const a = e.attributes;
  const role = (a.class || e.tag).split('.').pop()!;
  const input = /EditText|Spinner|SeekBar/.test(role);
  const interactive = a.enabled !== 'false' && (input || a.clickable === 'true' || a.checkable === 'true');
  // Screen readers announce a clickable container by the text inside it; a text field needs its own label.
  const name = input ? a['content-desc'] || a.hint || a.text || '' : label(e) || (interactive ? descendantsLabel(e) : '');
  return {
    role, id: (a['resource-id'] ?? '').split('/').pop() ?? '', name, rect: bounds(a.bounds ?? ''), interactive, input,
    scrollable: a.scrollable === 'true', children: e.children.map(androidNode),
  };
}

export function androidDriver(app: { id: string; path?: string; device?: string }): AppDriver {
  const adbPath = findAdb();
  const [packageName, activity] = app.id.split('/');
  const adb = (args: string[]) => new Promise<Buffer>((done, fail) => {
    execFile(adbPath, [...(app.device ? ['-s', app.device] : []), ...args], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 120000, windowsHide: true },
      (error, stdout, stderr) => error ? fail(new Error(`adb 失敗：${(stderr.toString() || error.message).split('\n')[0].trim()}`)) : done(stdout));
  });
  const shell = async (...args: string[]) => (await adb(['shell', ...args])).toString('utf8');
  let prepared = false, density = 420, version = 'android';
  const animations = ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'];
  const saved: string[] = [];

  async function prepare() {
    if (prepared) return;
    version = `Android ${(await shell('getprop', 'ro.build.version.release')).trim()}`;
    if (app.path) await adb(['install', '-r', '-g', app.path]);
    // Animations make captures differ run to run; the old values are put back afterwards.
    for (const name of animations) {
      saved.push((await shell('settings', 'get', 'global', name)).trim());
      await shell('settings', 'put', 'global', name, '0');
    }
    density = Number((await shell('wm', 'density')).match(/(\d+)\s*$/)?.[1] ?? 420);
    prepared = true;
  }

  return {
    get version() { return version; },
    async open(viewport: Viewport) {
      await prepare();
      await shell('am', 'force-stop', packageName);
      // A named size other than "Device" emulates that screen; "Device" keeps the real one.
      if (viewport.name !== 'Device') {
        density = Math.round(160 * (viewport.dpr ?? 1));
        await shell('wm', 'size', `${Math.round(viewport.width * (viewport.dpr ?? 1))}x${Math.round(viewport.height * (viewport.dpr ?? 1))}`);
        await shell('wm', 'density', String(density));
      }
      await adb(['logcat', '-c']);
      if (activity) await shell('am', 'start', '-W', '-n', app.id.replaceAll('$', '\\$')); // the device shell expands "$"
      else await shell('monkey', '-p', packageName, '-c', 'android.intent.category.LAUNCHER', '1');
      await sleep(2500);
    },
    async snapshot(screenshot): Promise<Screen> {
      await shell('uiautomator', 'dump', '/sdcard/visualguard.xml');
      const xml = (await adb(['exec-out', 'cat', '/sdcard/visualguard.xml'])).toString('utf8');
      const png = await adb(['exec-out', 'screencap', '-p']);
      await writeFile(screenshot, png);
      const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
      const hierarchy = parseXml(xml);
      const own = hierarchy.children.filter(c => c.attributes.package === packageName);
      if (!own.length) throw new Error(`畫面上沒有 ${packageName}（可能未啟動或被系統對話框遮住）`);
      const root: UiNode = { role: 'Screen', id: '', name: '', rect: { x: 0, y: 0, width, height }, interactive: false, input: false, scrollable: false, children: own.map(androidNode) };
      const scale = density / 160;
      // Status bar (clock, battery) and navigation bar are not part of the app.
      const volatile = [{ x: 0, y: 0, width, height: Math.round(28 * scale) }, { x: 0, y: height - Math.round(48 * scale), width, height: Math.round(48 * scale) }];
      return { root, width, height, minTouch: 48 * scale, volatile };
    },
    async activate(node) {
      const { x, y, width, height } = node.rect;
      await shell('input', 'tap', String(Math.round(x + width / 2)), String(Math.round(y + height / 2)));
      await sleep(1500);
    },
    async crash() {
      const log = (await adb(['logcat', '-d', '-b', 'crash'])).toString('utf8');
      if (!log.includes(packageName)) return undefined;
      const lines = log.split('\n').filter(l => /Exception|Error/.test(l));
      return (lines[0] ?? '應用程式當機').replace(/^.*?AndroidRuntime:\s*/, '').trim().slice(0, 300);
    },
    async close() { if (prepared) await shell('am', 'force-stop', packageName); },
    async dispose() {
      if (!prepared) return;
      await shell('am', 'force-stop', packageName).catch(() => {});
      await shell('wm', 'size', 'reset').catch(() => {});
      await shell('wm', 'density', 'reset').catch(() => {});
      await shell('rm', '-f', '/sdcard/visualguard.xml').catch(() => {});
      for (const [i, name] of animations.entries())
        await shell('settings', saved[i] === 'null' ? 'delete' : 'put', 'global', name, ...(saved[i] === 'null' ? [] : [saved[i]])).catch(() => {});
    },
  };
}
