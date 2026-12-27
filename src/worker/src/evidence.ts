import { readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import type { Finding, MaskRect } from './types.js';

const MAX_CROPS = 40;

export async function crop(source: PNG, box: MaskRect, scale: number, out: string): Promise<boolean> {
  const pad = 12;
  const x = Math.max(0, Math.floor((box.x - pad) * scale)), y = Math.max(0, Math.floor((box.y - pad) * scale));
  const w = Math.min(source.width - x, Math.ceil((box.width + pad * 2) * scale), 1600), h = Math.min(source.height - y, Math.ceil((box.height + pad * 2) * scale), 1200);
  if (w <= 0 || h <= 0) return false;
  const image = new PNG({ width: w, height: h });
  PNG.bitblt(source, image, x, y, w, h, 0, 0);
  // Red frame around the element.
  const fx = Math.round(box.x * scale) - x, fy = Math.round(box.y * scale) - y, fw = Math.round(box.width * scale), fh = Math.round(box.height * scale);
  const dot = (px: number, py: number) => { if (px >= 0 && py >= 0 && px < w && py < h) image.data.set([230, 30, 40, 255], (py * w + px) * 4); };
  for (let t = 0; t < 2; t++) {
    for (let px = fx; px < fx + fw; px++) { dot(px, fy + t); dot(px, fy + fh - 1 - t); }
    for (let py = fy; py < fy + fh; py++) { dot(fx + t, py); dot(fx + fw - 1 - t, py); }
  }
  await writeFile(out, PNG.sync.write(image));
  return true;
}

/** Gives every finding a picture: a crop around its element when it has one, otherwise the whole page. */
export async function attachEvidence(findings: Finding[], screenshot: string | undefined, dpr: number, outPrefix: string): Promise<void> {
  if (screenshot && findings.some(f => f.box && !f.screenshot)) {
    const image = PNG.sync.read(await readFile(screenshot));
    let n = 0;
    for (const finding of findings) {
      if (!finding.box || finding.screenshot || n >= MAX_CROPS) continue;
      const out = `${outPrefix}-e${n}.png`;
      if (await crop(image, finding.box, dpr, out)) { finding.screenshot = out; n++; }
    }
  }
  for (const finding of findings) finding.screenshot ??= screenshot;
}
