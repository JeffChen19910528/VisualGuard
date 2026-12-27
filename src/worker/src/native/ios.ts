import { writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import type { MaskRect } from '../types.js';
import { sleep, type AppDriver } from './driver.js';
import type { Screen, UiNode } from './tree.js';
import { parseXml, type XmlElement } from './xml.js';

const INPUTS = /TextField|SecureTextField|TextView|Slider|Picker|SearchField/;
const CONTROLS = /Button|Switch|Link|Cell|SegmentedControl|Stepper/;
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';

export function iosNode(e: XmlElement, scale: number): UiNode {
  const a = e.attributes;
  const role = (a.type || e.tag).replace('XCUIElementType', '');
  const rect: MaskRect = { x: Math.round(Number(a.x ?? 0) * scale), y: Math.round(Number(a.y ?? 0) * scale), width: Math.round(Number(a.width ?? 0) * scale), height: Math.round(Number(a.height ?? 0) * scale) };
  const input = INPUTS.test(role);
  const interactive = a.enabled !== 'false' && a.visible !== 'false' && (input || CONTROLS.test(role));
  // Status bar, keyboard and home indicator belong to the system.
  const children = /StatusBar|Keyboard/.test(role) ? [] : e.children.map(c => iosNode(c, scale));
  return {
    role, id: a.name && a.name !== a.label ? a.name : '', name: a.label || (input ? a.placeholderValue ?? '' : a.name ?? ''), rect, interactive, input,
    scrollable: /ScrollView|Table|CollectionView/.test(role), children,
  };
}

/** Not fetch: its built-in 300 s limit on response headers cuts off a cold WebDriverAgent build whatever the signal says. */
export function requestJson(url: string, method: string, body: unknown, signal: AbortSignal): Promise<{ ok: boolean; status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : undefined;
    const headers = { 'Content-Type': 'application/json', ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}) };
    const request = (url.startsWith('https:') ? https : http).request(url, { method, headers, signal, agent: false }, response => {
      const chunks: Buffer[] = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        const status = response.statusCode ?? 0;
        try { resolve({ ok: status >= 200 && status < 300, status, data: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); } catch (e) { reject(e); }
      });
    });
    request.on('error', reject);
    request.end(payload);
  });
}

/** iOS needs macOS, a booted simulator and a local Appium server with the XCUITest driver. */
export function iosDriver(app: { id: string; path?: string; device?: string; appiumUrl?: string }): AppDriver {
  const server = (app.appiumUrl || 'http://127.0.0.1:4723').replace(/\/$/, '');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(server).hostname)) throw new Error('Appium 伺服器必須在本機');
  let session = '';
  let version = 'iOS';

  async function call(method: string, route: string, body?: unknown, timeout = 120000): Promise<any> {
    const signal = AbortSignal.timeout(timeout);
    const { ok, status, data } = await requestJson(server + route, method, body, signal).catch(() => {
      throw new Error(signal.aborted ? `Appium 在 ${timeout / 1000} 秒內沒有回應（${server}）` : `無法連線到 Appium（${server}）`);
    });
    if (!ok) throw new Error(`Appium：${String(data?.value?.message ?? status).split('\n')[0]}`);
    return data.value;
  }

  async function ensureSession() {
    if (session) return;
    const value = await call('POST', '/session', { capabilities: { alwaysMatch: {
      platformName: 'iOS', 'appium:automationName': 'XCUITest', 'appium:bundleId': app.id,
      ...(app.path ? { 'appium:app': app.path } : {}), ...(app.device ? { 'appium:udid': app.device } : {}),
      'appium:newCommandTimeout': 600,
    } } }, 600000);
    session = value.sessionId;
    version = `iOS ${value.capabilities?.platformVersion ?? ''}`.trim();
  }
  const command = (method: string, route: string, body?: unknown) => call(method, `/session/${session}${route}`, body);

  return {
    get version() { return version; },
    async open() {
      await ensureSession();
      await command('POST', '/execute/sync', { script: 'mobile: terminateApp', args: [{ bundleId: app.id }] });
      await command('POST', '/execute/sync', { script: 'mobile: activateApp', args: [{ bundleId: app.id }] });
      await sleep(2000);
    },
    async snapshot(screenshot): Promise<Screen> {
      const png = Buffer.from(await command('GET', '/screenshot'), 'base64');
      await writeFile(screenshot, png);
      const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
      const window = await command('GET', '/window/rect');
      const scale = width / window.width;
      const source = parseXml(await command('GET', '/source'));
      const app1 = source.tag === 'AppiumAUT' ? source.children[0] : source;
      return { root: iosNode(app1, scale), width, height, minTouch: 44 * scale, volatile: [{ x: 0, y: 0, width, height: Math.round(54 * scale) }] };
    },
    async activate(node) {
      const using = node.id ? 'accessibility id' : '-ios predicate string';
      const value = node.id || `label == "${node.name.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
      const element = await command('POST', '/element', { using, value });
      await command('POST', `/element/${element[ELEMENT]}/click`, {});
      await sleep(1500);
    },
    async crash() {
      if (!session) return undefined;
      // 1 = not running; 4 = in the foreground.
      const state = await command('POST', '/execute/sync', { script: 'mobile: queryAppState', args: [{ bundleId: app.id }] });
      return state === 1 ? '應用程式已不在執行' : undefined;
    },
    async close() {},
    async dispose() { if (session) await call('DELETE', `/session/${session}`).catch(() => {}); session = ''; },
  };
}
