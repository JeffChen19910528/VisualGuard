/* Runs inside the page: must stay self-contained (no imports, no outer references). */
export interface DomRaw {
  ruleId: string; confidence: 'High' | 'Medium' | 'Low'; confidenceReason: string; source: 'DOM Rule' | 'CSS Rule';
  selector?: string; message: string; measurements?: Record<string, unknown>;
  box?: { x: number; y: number; width: number; height: number }; severity?: 'Critical' | 'High' | 'Medium' | 'Low' | 'Info';
}
export interface DomOptions { scrollSelectors: string[]; touch: boolean }

export function domChecks(options: DomOptions): { findings: DomRaw[]; interactive: string[] } {
  const findings: DomRaw[] = [];
  const counts: Record<string, number> = {};
  const startX = window.scrollX, startY = window.scrollY;
  window.scrollTo(0, 0);
  const vw = document.documentElement.clientWidth;

  const selectorOf = (el: Element): string => {
    if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
    const parts: string[] = [];
    let node: Element | null = el;
    while (node && node !== document.body && node !== document.documentElement && parts.length < 6) {
      if (node !== el && node.id) { parts.unshift('#' + CSS.escape(node.id)); return parts.join(' > '); }
      const tag = node.localName;
      const same = node.parentElement ? Array.from(node.parentElement.children).filter(c => c.localName === tag) : [];
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
      node = node.parentElement;
    }
    return parts.length ? parts.join(' > ') : el.localName;
  };
  const boxOf = (r: DOMRect) => ({ x: Math.round(r.left + window.scrollX), y: Math.round(r.top + window.scrollY), width: Math.round(r.width), height: Math.round(r.height) });
  const PER_RULE = 25;
  const full = (ruleId: string) => (counts[ruleId] ?? 0) >= PER_RULE;
  const add = (el: Element | null, finding: Omit<DomRaw, 'selector' | 'box'>) => {
    if (full(finding.ruleId)) return;
    counts[finding.ruleId] = (counts[finding.ruleId] ?? 0) + 1;
    findings.push(el ? { ...finding, selector: selectorOf(el), box: boxOf(el.getBoundingClientRect()) } : finding);
  };
  // Ancestor questions are answered once per element, so the whole page costs O(n) instead of O(n × depth).
  const transparent = new Map<Element, boolean>();
  const isTransparent = (el: Element): boolean => {
    let known = transparent.get(el);
    if (known === undefined) {
      known = Number(getComputedStyle(el).opacity) === 0 || (!!el.parentElement && isTransparent(el.parentElement));
      transparent.set(el, known);
    }
    return known;
  };
  const visible = (el: Element): boolean => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility !== 'visible' || isTransparent(el)) return false;
    return el.getClientRects().length > 0;
  };
  const screenReaderOnly = (el: Element): boolean => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return (r.width <= 1 && r.height <= 1 && s.overflow === 'hidden') || (s.position === 'absolute' && s.clip !== 'auto' && r.width <= 1);
  };
  const configured = (el: Element) => options.scrollSelectors.some(s => { try { return !!el.closest(s); } catch { return false; } });
  const clipping = new Map<Element, boolean>();
  const clipsItsContent = (n: Element | null): boolean => {
    if (!n || n === document.body || n === document.documentElement) return false;
    let known = clipping.get(n);
    if (known === undefined) {
      const o = getComputedStyle(n).overflowX;
      known = o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip' || clipsItsContent(n.parentElement);
      clipping.set(n, known);
    }
    return known;
  };
  const inScrollRegion = (el: Element): boolean => configured(el) || clipsItsContent(el.parentElement);

  const all = Array.from(document.body?.querySelectorAll('*') ?? []).filter(el => !el.closest('svg') || el.localName === 'svg').slice(0, 5000);
  const shown = all.filter(visible);

  // Outside the viewport (outermost offender only)
  const offenders = new Set<Element>();
  for (const el of shown) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.right <= 0 || inScrollRegion(el) || screenReaderOnly(el)) continue;
    if (r.right > vw + 1 || r.left < -1) offenders.add(el);
  }
  for (const el of offenders) {
    if (el.parentElement && offenders.has(el.parentElement)) continue;
    const r = el.getBoundingClientRect();
    add(el, { ruleId: 'VG-LAY-002', confidence: 'High', confidenceReason: '元素邊界超出視窗且沒有任何可捲動或裁切的祖先容器', source: 'DOM Rule',
      message: `元素超出視窗寬度 ${Math.round(Math.max(r.right - vw, -r.left))}px`, measurements: { left: Math.round(r.left), right: Math.round(r.right), viewportWidth: vw } });
  }
  const docWidth = document.documentElement.scrollWidth;
  if (docWidth > vw + 1) {
    const first = [...offenders].find(e => !e.parentElement || !offenders.has(e.parentElement));
    add(first ?? document.documentElement, { ruleId: 'VG-LAY-001', confidence: first ? 'High' : 'Medium',
      confidenceReason: first ? '文件捲動寬度大於視窗，且找到超出的元素' : '文件捲動寬度大於視窗，但無法指認來源元素', source: 'DOM Rule',
      message: `整頁出現水平捲動：內容寬 ${docWidth}px，視窗寬 ${vw}px`, measurements: { scrollWidth: docWidth, viewportWidth: vw } });
  }

  // Text clipping and overflow
  for (const el of shown) {
    const h = el as HTMLElement;
    const ownText = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent!.trim().length > 1);
    if (!ownText || screenReaderOnly(el) || !h.clientWidth || configured(el)) continue;
    const s = getComputedStyle(el);
    const dx = h.scrollWidth - h.clientWidth, dy = h.scrollHeight - h.clientHeight;
    const measurements = { scrollWidth: h.scrollWidth, clientWidth: h.clientWidth, scrollHeight: h.scrollHeight, clientHeight: h.clientHeight, overflowX: s.overflowX, overflowY: s.overflowY };
    const hiddenX = s.overflowX === 'hidden' || s.overflowX === 'clip', hiddenY = s.overflowY === 'hidden' || s.overflowY === 'clip';
    if (dx > 2 && hiddenX) {
      const ellipsis = s.textOverflow === 'ellipsis';
      add(el, { ruleId: 'VG-LAY-005', confidence: ellipsis ? 'Medium' : 'High', severity: ellipsis ? 'Low' : 'Medium',
        confidenceReason: ellipsis ? '文字被省略號截斷，可能為刻意設計' : '文字內容寬於容器且被 overflow 隱藏', source: 'CSS Rule', message: `文字被截斷，隱藏約 ${dx}px`, measurements });
    } else if (dx > 4 && s.overflowX === 'visible' && s.display !== 'inline') {
      add(el, { ruleId: 'VG-LAY-006', confidence: 'Medium', confidenceReason: '文字超出自身盒模型，是否造成視覺問題需看截圖', source: 'DOM Rule', message: `文字溢出容器 ${dx}px`, measurements });
    }
    if (dy > 6 && hiddenY && s.getPropertyValue('-webkit-line-clamp') === 'none') {
      add(el, { ruleId: 'VG-LAY-008', confidence: 'Medium', confidenceReason: '固定高度容器隱藏了超出的文字', source: 'CSS Rule', message: `內容在垂直方向被裁切 ${dy}px`, measurements });
    }
  }

  // Interactive controls
  const interactive = shown.filter(el => el.matches('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=menuitem]') && !screenReaderOnly(el)).slice(0, 300);
  for (const el of interactive) {
    const r = el.getBoundingClientRect();
    const inlineLink = el.localName === 'a' && getComputedStyle(el).display === 'inline';
    if (r.width < 1 || r.height < 1) {
      if (!el.firstElementChild) add(el, { ruleId: 'VG-LAY-007', confidence: 'Medium', confidenceReason: '可見的互動控制項尺寸為零', source: 'DOM Rule', message: '互動控制項尺寸為零，無法點擊', measurements: { width: r.width, height: r.height } });
    } else if (options.touch && !inlineLink && (r.width < 24 || r.height < 24)) {
      add(el, { ruleId: 'VG-LAY-007', confidence: 'Medium', severity: 'Low', confidenceReason: '觸控目標小於 24×24 CSS px', source: 'DOM Rule', message: `觸控目標過小：${Math.round(r.width)}×${Math.round(r.height)}px`, measurements: { width: r.width, height: r.height, minimum: 24 } });
    }
    const right = r.right + window.scrollX, bottom = r.bottom + window.scrollY;
    if (r.width > 1 && (right <= 0 || bottom <= 0)) {
      (el as HTMLElement).focus({ preventScroll: true });
      const after = el.getBoundingClientRect();
      (el as HTMLElement).blur();
      if (after.right <= 0 || after.bottom <= 0) add(el, { ruleId: 'VG-LAY-009', confidence: 'Medium', confidenceReason: '控制項位於文件原點之外，聚焦後仍不會出現', source: 'DOM Rule', message: '互動控制項位於無法捲動到的位置', measurements: { right, bottom } });
    }
  }

  // Overlap between interactive controls. Sweeping from top to bottom only pairs controls whose
  // vertical ranges meet, which avoids measuring every control against every other one.
  const boxes = interactive.map((el, index) => ({ el, index, r: el.getBoundingClientRect() }));
  const byTop = [...boxes].sort((a, b) => a.r.top - b.r.top);
  const pairs: { first: typeof boxes[number]; second: typeof boxes[number]; w: number; h: number; ratio: number }[] = [];
  for (let i = 0; i < byTop.length; i++) for (let j = i + 1; j < byTop.length && byTop[j].r.top < byTop[i].r.bottom - 2; j++) {
    const [first, second] = byTop[i].index < byTop[j].index ? [byTop[i], byTop[j]] : [byTop[j], byTop[i]];
    if (first.el.contains(second.el) || second.el.contains(first.el)) continue;
    const p = first.r, q = second.r;
    const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
    if (w <= 2 || h <= 2) continue;
    const ratio = (w * h) / Math.max(1, Math.min(p.width * p.height, q.width * q.height));
    if (ratio >= 0.15) pairs.push({ first, second, w, h, ratio });
  }
  // Report in document order, so the per-rule cap keeps the same findings on every run.
  pairs.sort((a, b) => a.first.index - b.first.index || a.second.index - b.second.index);
  const overlapped = new Set<Element>();
  for (const { first, second, w, h, ratio } of pairs) {
    const a = first.el, b = second.el;
    overlapped.add(a); overlapped.add(b);
    // Selectors are costly to build and a crowded page has far more pairs than are reported.
    if (full('VG-LAY-003')) continue;
    const other = selectorOf(b);
    add(a, { ruleId: 'VG-LAY-003', confidence: ratio > 0.4 ? 'High' : 'Medium', confidenceReason: `兩個互動控制項重疊面積占較小者 ${Math.round(ratio * 100)}%`, source: 'DOM Rule',
      message: `互動元素與 ${other} 重疊`, measurements: { otherSelector: other, overlapWidth: Math.round(w), overlapHeight: Math.round(h), ratio: Number(ratio.toFixed(2)) } });
  }

  // Hit target obstruction
  for (const el of interactive) {
    if (overlapped.has(el) || (el as HTMLInputElement).disabled) continue;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (r.width < 2 || x < 0 || x >= vw || y < 0 || y >= window.innerHeight) continue;
    const top = document.elementFromPoint(x, y);
    if (!top || el === top || el.contains(top) || top.contains(el) || top.closest('label')?.control === el) continue;
    if (full('VG-LAY-004')) continue;
    const covering = selectorOf(top);
    add(el, { ruleId: 'VG-LAY-004', confidence: 'Medium', confidenceReason: '控制項中心點被其他元素覆蓋（置中捲動後量測）', source: 'DOM Rule',
      message: `互動元素被 ${covering} 遮擋`, measurements: { coveringSelector: covering, x: Math.round(x), y: Math.round(y) } });
  }
  window.scrollTo(0, 0);

  // Images
  for (const img of Array.from(document.images)) {
    if (!visible(img) && img.complete && img.naturalWidth) continue;
    const r = img.getBoundingClientRect();
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
      add(img, { ruleId: 'VG-IMG-001', confidence: 'High', confidenceReason: '瀏覽器回報圖片解碼或下載失敗', source: 'DOM Rule', message: '圖片載入失敗', measurements: { src: img.getAttribute('src')!.split('?')[0].slice(0, 200) } });
      continue;
    }
    const fit = getComputedStyle(img).objectFit;
    if (img.naturalWidth > 1 && img.naturalHeight > 1 && r.width > 8 && r.height > 8 && fit === 'fill') {
      const natural = img.naturalWidth / img.naturalHeight, display = img.clientWidth / Math.max(1, img.clientHeight);
      const distortion = Math.abs(display / natural - 1);
      if (distortion > 0.1) add(img, { ruleId: 'VG-IMG-002', confidence: distortion > 0.25 ? 'High' : 'Medium', confidenceReason: 'object-fit: fill 下顯示比例與原始比例不同', source: 'CSS Rule',
        message: `圖片比例變形 ${Math.round(distortion * 100)}%`, measurements: { natural: `${img.naturalWidth}×${img.naturalHeight}`, display: `${img.clientWidth}×${img.clientHeight}` } });
    }
  }

  // Large empty blocks
  for (const el of shown) {
    if (!el.matches('div,section,article,aside,main') || el.children.length || el.textContent!.trim()) continue;
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    if (r.width >= 200 && r.height >= 200 && s.backgroundImage === 'none')
      add(el, { ruleId: 'VG-LAY-010', confidence: 'Low', confidenceReason: '大型區塊沒有文字、子元素或背景圖；也可能是裝飾', source: 'DOM Rule', message: `空白區塊 ${Math.round(r.width)}×${Math.round(r.height)}px`, measurements: { width: r.width, height: r.height } });
  }

  if (!document.querySelector('meta[name=viewport]'))
    add(null, { ruleId: 'VG-RSP-002', confidence: 'High', confidenceReason: '文件沒有 viewport meta 標籤', source: 'DOM Rule', message: '缺少 <meta name="viewport">，行動裝置會以桌面寬度排版' });

  // Pointer-only controls
  for (const el of shown) {
    if (!el.matches('div,span,li,img,td,p') || !el.hasAttribute('onclick')) continue;
    if ((el as HTMLElement).tabIndex < 0 && !el.querySelector('a[href],button'))
      add(el, { ruleId: 'VG-A11Y-006', confidence: 'High', confidenceReason: '元素有 onclick 但無法以鍵盤聚焦', source: 'DOM Rule', message: '可點擊元素無法用鍵盤操作' });
  }

  window.scrollTo(startX, startY);
  // Names of controls the user can reach, used to compare viewports.
  const names = interactive.map(el => `${el.localName}:${(el.getAttribute('aria-label') || el.textContent || el.getAttribute('name') || '').trim().replace(/\s+/g, ' ').slice(0, 60)}`).filter(n => !n.endsWith(':'));
  return { findings, interactive: [...new Set(names)] };
}
