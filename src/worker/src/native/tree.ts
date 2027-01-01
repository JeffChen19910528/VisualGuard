import { DESTRUCTIVE } from '../safety.js';
import type { Finding, MaskRect } from '../types.js';

/** One element of a native UI, in screenshot pixels. */
export interface UiNode {
  role: string;
  /** Automation id or resource id; stable between runs when the app provides it. */
  id: string;
  name: string;
  rect: MaskRect;
  interactive: boolean;
  input: boolean;
  scrollable: boolean;
  children: UiNode[];
  /** Driver-private handle used to activate the element. */
  ref?: string;
}

export interface Screen {
  root: UiNode;
  width: number;
  height: number;
  /** Smallest comfortable touch target in pixels; 0 on pointer platforms. */
  minTouch: number;
  /** Areas that change by themselves (status bar clock), excluded from comparison. */
  volatile: MaskRect[];
}

/** `order` and `end` delimit the subtree in the depth-first list, so ancestry is a constant-time question. */
interface Placed { node: UiNode; selector: string; scrolled: boolean; order: number; end: number }

const contains = (a: Placed, b: Placed) => a.order < b.order && b.order <= a.end;

/** Depth-first list with a selector that depends on structure and ids, never on coordinates. */
export function flatten(root: UiNode): Placed[] {
  const out: Placed[] = [];
  const walk = (node: UiNode, parent: string, scrolled: boolean, index: number) => {
    const own = node.id ? `${node.role}#${node.id}` : index > 0 ? `${node.role}[${index + 1}]` : node.role;
    const selector = parent ? `${parent} > ${own}` : own;
    const placed = { node, selector, scrolled, order: out.length, end: out.length };
    out.push(placed);
    const seen = new Map<string, number>();
    for (const child of node.children) {
      const n = seen.get(child.role) ?? 0;
      seen.set(child.role, n + 1);
      walk(child, selector, scrolled || node.scrollable, n);
    }
    placed.end = out.length - 1;
  };
  walk(root, '', false, 0);
  return out;
}

const PER_RULE = 25;

/** The deterministic checks that a UI tree can actually support. */
export function treeChecks(screen: Screen): { findings: Finding[]; interactive: string[] } {
  const all = flatten(screen.root);
  const findings: Finding[] = [];
  const counts = new Map<string, number>();
  const add = (item: Placed, finding: Omit<Finding, 'selector' | 'box' | 'source'>) => {
    const n = (counts.get(finding.ruleId) ?? 0) + 1;
    counts.set(finding.ruleId, n);
    if (n <= PER_RULE) findings.push({ ...finding, source: 'UI Tree', selector: item.selector, box: item.node.rect });
  };
  const controls = all.filter(i => i.node.interactive);

  for (const item of controls) {
    const { rect, name, input } = item.node;
    if (rect.width < 1 || rect.height < 1) {
      add(item, { ruleId: 'VG-LAY-007', confidence: 'Medium', confidenceReason: '互動控制項尺寸為零', message: '互動控制項尺寸為零，無法操作', measurements: { width: rect.width, height: rect.height } });
      continue;
    }
    if (screen.minTouch && (rect.width < screen.minTouch - 1 || rect.height < screen.minTouch - 1))
      add(item, { ruleId: 'VG-LAY-007', severity: 'Low', confidence: 'Medium', confidenceReason: '觸控目標小於平台建議尺寸', message: `觸控目標過小：${rect.width}×${rect.height}px（建議至少 ${Math.round(screen.minTouch)}px）`, measurements: { width: rect.width, height: rect.height, minimum: Math.round(screen.minTouch) } });
    const over = Math.max(rect.x + rect.width - screen.width, rect.y + rect.height - screen.height, -rect.x, -rect.y);
    if (over > 2 && !item.scrolled)
      add(item, { ruleId: 'VG-LAY-002', confidence: 'High', confidenceReason: '控制項邊界超出視窗且沒有可捲動的上層容器', message: `控制項超出視窗 ${Math.round(over)}px`, measurements: { ...rect, windowWidth: screen.width, windowHeight: screen.height } });
    if (!name.trim())
      add(item, input
        ? { ruleId: 'VG-A11Y-002', confidence: 'High', confidenceReason: '輸入欄位沒有可供輔助技術讀取的名稱', message: '輸入欄位缺少標籤' }
        : { ruleId: 'VG-A11Y-001', confidence: 'High', confidenceReason: '互動控制項沒有可供輔助技術讀取的名稱', message: '控制項缺少可存取名稱' });
  }

  // Sweep from top to bottom so only controls whose vertical ranges meet are compared.
  const sized = controls.filter(i => i.node.rect.width > 0 && i.node.rect.height > 0);
  const byTop = [...sized].sort((a, b) => a.node.rect.y - b.node.rect.y);
  for (let i = 0; i < byTop.length; i++) {
    const a = byTop[i], p = a.node.rect;
    for (let j = i + 1; j < byTop.length && byTop[j].node.rect.y < p.y + p.height - 2; j++) {
      const b = byTop[j], q = b.node.rect;
      if (contains(a, b) || contains(b, a)) continue;
      const w = Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x), h = Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y);
      if (w <= 2 || h <= 2) continue;
      const ratio = (w * h) / Math.max(1, Math.min(p.width * p.height, q.width * q.height));
      if (ratio < 0.15) continue;
      add(a, { ruleId: 'VG-LAY-003', confidence: ratio > 0.4 ? 'High' : 'Medium', confidenceReason: `兩個控制項重疊面積占較小者 ${Math.round(ratio * 100)}%`, message: `控制項與 ${b.selector} 重疊`, measurements: { otherSelector: b.selector, ratio: Number(ratio.toFixed(2)) } });
    }
  }

  const names = controls.map(i => `${i.node.role}:${i.node.name.trim().slice(0, 60)}`).filter(n => !n.endsWith(':'));
  return { findings, interactive: [...new Set(names)] };
}

/** A route such as "/Settings/About" means: activate "Settings", then "About". */
export function routeSteps(route: string): string[] {
  const steps = route.split('/').filter(Boolean);
  const unsafe = steps.find(s => DESTRUCTIVE.test(s));
  if (unsafe) throw new Error(`步驟「${unsafe}」看起來會造成資料變更，VisualGuard 不會點擊`);
  return steps;
}

export function findStep(root: UiNode, step: string): UiNode | undefined {
  const all = flatten(root).map(i => i.node);
  const wanted = step.trim().toLowerCase();
  const matches = (n: UiNode) => n.name.trim().toLowerCase() === wanted || n.id.toLowerCase() === wanted;
  return all.find(n => n.interactive && matches(n)) ?? all.find(matches);
}
