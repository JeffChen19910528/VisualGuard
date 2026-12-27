/** Minimal reader for the attribute-only XML that uiautomator and Appium produce. */
export interface XmlElement { tag: string; attributes: Record<string, string>; children: XmlElement[] }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (value: string) => value.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (whole, key: string) => {
  if (key[0] !== '#') return ENTITIES[key] ?? whole;
  const code = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
  return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
});

export function parseXml(text: string): XmlElement {
  const root: XmlElement = { tag: '#root', attributes: {}, children: [] };
  const stack = [root];
  const tags = /<(\/?)([\w.$:-]+)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>/g;
  for (let m = tags.exec(text); m; m = tags.exec(text)) {
    const [, closing, tag, rawAttributes, selfClosing] = m;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const attributes: Record<string, string> = {};
    for (const a of rawAttributes.matchAll(/([\w:.-]+)="([^"]*)"/g)) attributes[a[1]] = decode(a[2]);
    const element = { tag, attributes, children: [] };
    stack[stack.length - 1].children.push(element);
    if (!selfClosing) stack.push(element);
  }
  if (!root.children.length) throw new Error('無法解析元件樹');
  return root.children[0];
}
