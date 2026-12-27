import { writeFile } from 'node:fs/promises';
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

/** iOS needs macOS, a booted simulator and a local Appium server with the XCUITest driver. */
export function iosDriver(app: { id: string; path?: string; device?: string; appiumUrl?: string }): AppDriver {
  const server = (app.appiumUrl || 'http://127.0.0.1:4723').replace(/\/$/, '');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(server).hostname)) throw new Error('Appium 伺服器必須在本機');
  let session = '';
  let version = 'iOS';

  async function call(method: string, route: string, body?: unknown, timeout = 120000): Promise<any> {
    let response: Response;
    try {
      response = await fetch(server + route, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout) });
    } catch { throw new Error(`無法連線到 Appium（${server}）`); }
    const data: any = await response.json();
    if (!response.ok) throw new Error(`Appium：${String(data?.value?.message ?? response.status).split('\n')[0]}`);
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
