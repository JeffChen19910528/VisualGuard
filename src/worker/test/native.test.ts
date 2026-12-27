import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { androidNode } from '../dist/native/android.js';
import { iosDriver, iosNode, requestJson } from '../dist/native/ios.js';
import { applicableRules, NATIVE_RULES } from '../dist/native/runner.js';
import { findStep, flatten, routeSteps, treeChecks, type UiNode } from '../dist/native/tree.js';
import { parseXml } from '../dist/native/xml.js';
import { RUN_RULES, ruleOutcomes } from '../dist/checks/rules.js';

const node = (role: string, rect: [number, number, number, number], extra: Partial<UiNode> = {}): UiNode => ({
  role, id: '', name: role, rect: { x: rect[0], y: rect[1], width: rect[2], height: rect[3] }, interactive: true, input: false, scrollable: false, children: [], ...extra,
});
const screen = (children: UiNode[], minTouch = 0) => ({ root: node('Window', [0, 0, 400, 400], { interactive: false, children }), width: 400, height: 400, minTouch, volatile: [] });
const rules = (s: ReturnType<typeof screen>) => treeChecks(s).findings.map(f => f.ruleId).sort();

describe('native UI tree rules', () => {
  it('accepts a clean screen', () => expect(rules(screen([node('Button', [10, 10, 100, 40]), node('Button', [10, 60, 100, 40])]))).toEqual([]));
  it('finds unnamed controls and unlabeled inputs', () => {
    expect(rules(screen([node('Button', [10, 10, 100, 40], { name: '' }), node('Edit', [10, 60, 100, 40], { name: ' ', input: true })]))).toEqual(['VG-A11Y-001', 'VG-A11Y-002']);
  });
  it('finds overlap but not parent and child', () => {
    expect(rules(screen([node('Button', [10, 10, 100, 40]), node('Button', [50, 20, 100, 40])]))).toEqual(['VG-LAY-003']);
    expect(rules(screen([node('Row', [0, 0, 200, 60], { children: [node('Button', [10, 10, 100, 40])] })]))).toEqual([]);
  });
  it('reports controls outside the window unless they can be scrolled to', () => {
    expect(rules(screen([node('Button', [350, 10, 100, 40])]))).toEqual(['VG-LAY-002']);
    expect(rules(screen([node('List', [0, 0, 400, 400], { interactive: false, scrollable: true, children: [node('Button', [10, 500, 100, 40])] })]))).toEqual([]);
  });
  it('applies the touch target minimum only on touch platforms', () => {
    const small = [node('Button', [10, 10, 20, 20])];
    expect(rules(screen(small, 48))).toEqual(['VG-LAY-007']);
    expect(rules(screen(small))).toEqual([]);
  });
  it('builds selectors that do not depend on positions', () => {
    const tree = (x: number) => screen([node('Button', [x, 0, 10, 10]), node('Button', [x, 20, 10, 10], { id: 'save' })]).root;
    expect(flatten(tree(1)).map(i => i.selector)).toEqual(['Window', 'Window > Button', 'Window > Button#save']);
    expect(flatten(tree(1)).map(i => i.selector)).toEqual(flatten(tree(99)).map(i => i.selector));
  });
  it('never marks a rule the platform cannot check as passed', () => {
    const outcomes = ruleOutcomes({ enabled: new Set(RUN_RULES), findings: [], notAssessed: new Map(), status: 'Completed', widestViewport: true, applicable: NATIVE_RULES });
    expect(outcomes.filter(o => o.outcome === 'Passed').every(o => NATIVE_RULES.has(o.ruleId))).toBe(true);
    expect(outcomes.find(o => o.ruleId === 'VG-A11Y-004')!.outcome).toBe('Skipped');
  });
  it('does not claim touch target checks on a mouse platform', () => {
    expect(applicableRules('windows').has('VG-LAY-007')).toBe(false);
    expect(applicableRules('android').has('VG-LAY-007')).toBe(true);
  });
});

describe('screen navigation (security)', () => {
  it('splits a screen path into steps and refuses destructive ones', () => {
    expect(routeSteps('/Settings/About')).toEqual(['Settings', 'About']);
    expect(() => routeSteps('/Delete')).toThrow();
  });
  it('prefers the control over a label with the same text', () => {
    const root = screen([node('Text', [0, 0, 10, 10], { name: 'Details', interactive: false }), node('Button', [0, 20, 10, 10], { name: 'Details' })]).root;
    expect(findStep(root, 'details')!.role).toBe('Button');
  });
});

describe('platform tree parsing', () => {
  it('reads uiautomator output, naming clickable containers by their text', () => {
    const root = parseXml('<?xml version="1.0"?><hierarchy><node class="android.widget.LinearLayout" clickable="true" enabled="true" bounds="[0,0][200,100]">' +
      '<node class="android.widget.TextView" text="Tom &amp; Jerry" bounds="[0,0][100,50]" /></node><node class="android.widget.EditText" text="" enabled="true" bounds="[0,100][200,150]" /></hierarchy>');
    const [row, field] = root.children.map(androidNode);
    expect(row).toMatchObject({ name: 'Tom & Jerry', interactive: true, rect: { x: 0, y: 0, width: 200, height: 100 } });
    expect(field).toMatchObject({ name: '', input: true });
  });
  it('converts iOS points to screenshot pixels and ignores the status bar', () => {
    const root = parseXml('<XCUIElementTypeApplication type="XCUIElementTypeApplication" x="0" y="0" width="390" height="844"><XCUIElementTypeStatusBar type="XCUIElementTypeStatusBar" x="0" y="0" width="390" height="47">' +
      '<XCUIElementTypeButton type="XCUIElementTypeButton" label="battery" x="0" y="0" width="10" height="10"/></XCUIElementTypeStatusBar>' +
      '<XCUIElementTypeButton type="XCUIElementTypeButton" name="save" label="Save" x="10" y="20" width="100" height="44"/></XCUIElementTypeApplication>');
    const tree = iosNode(root, 3);
    expect(tree.children[0].children).toEqual([]);
    expect(tree.children[1]).toMatchObject({ name: 'Save', id: 'save', interactive: true, rect: { x: 30, y: 60, width: 300, height: 132 } });
  });
});

describe('Appium requests', () => {
  const viewport = { name: 'Device', width: 390, height: 844, dpr: 1 };
  async function serve(handler: http.RequestListener, use: (url: string) => Promise<void>) {
    const server = http.createServer(handler);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try { await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}`); } finally { server.closeAllConnections(); server.close(); }
  }
  it('sends JSON and reads the reply', () => serve((req, res) => {
    let body = ''; req.on('data', c => body += c); req.on('end', () => res.end(JSON.stringify({ value: [req.method, JSON.parse(body)] })));
  }, async url => {
    expect(await requestJson(url, 'POST', { label: '設定' }, AbortSignal.timeout(5000))).toEqual({ ok: true, status: 200, data: { value: ['POST', { label: '設定' }] } });
  }));
  it('stops waiting when the signal fires', () => serve(() => {}, async url => {
    await expect(requestJson(url, 'GET', undefined, AbortSignal.timeout(50))).rejects.toThrow();
  }));
  it('passes on the message of an Appium error', () => serve((_, res) => { res.statusCode = 500; res.end(JSON.stringify({ value: { message: 'no device\nstack' } })); }, async url => {
    await expect(iosDriver({ id: 'x', appiumUrl: url }).open(viewport)).rejects.toThrow(/^Appium：no device$/);
  }));
  it('says so when Appium is not running', async () => {
    let closed = ''; await serve(() => {}, async url => { closed = url; });
    await expect(iosDriver({ id: 'x', appiumUrl: closed }).open(viewport)).rejects.toThrow('無法連線到 Appium');
  });
});
