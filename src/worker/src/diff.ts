import { readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import type { MaskRect } from './types.js';

export interface DiffOutput { diffPixels: number; diffRatio: number; regions: MaskRect[]; width: number; height: number }

function pad(source: PNG, width: number, height: number, fill: number): PNG {
  // Same size is the common case: no copy needed, the decoded image is ours to mask.
  if (source.width === width && source.height === height) return source;
  const out = new PNG({ width, height });
  out.data.fill(fill);
  for (let y = 0; y < source.height; y++) source.data.copy(out.data, y * width * 4, y * source.width * 4, (y + 1) * source.width * 4);
  return out;
}

const MASK = Buffer.from([255, 0, 255, 255]);

/** Covers a rectangle with the mask colour, one native fill per row. */
export function paint(image: PNG, rect: MaskRect) {
  const x0 = Math.max(0, Math.floor(rect.x)), x1 = Math.min(image.width, Math.ceil(rect.x + rect.width));
  const y0 = Math.max(0, Math.floor(rect.y)), y1 = Math.min(image.height, Math.ceil(rect.y + rect.height));
  if (x1 <= x0) return;
  for (let y = y0; y < y1; y++) image.data.fill(MASK, (y * image.width + x0) * 4, (y * image.width + x1) * 4);
}

/** Bounding boxes of connected changed cells on a coarse grid. */
export function findRegions(changed: Uint8Array, width: number, height: number, cell = 16): MaskRect[] {
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell);
  const grid = new Uint8Array(cols * rows);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (changed[y * width + x]) grid[Math.floor(y / cell) * cols + Math.floor(x / cell)] = 1;
  const regions: MaskRect[] = [];
  for (let start = 0; start < grid.length && regions.length < 50; start++) {
    if (!grid[start]) continue;
    const stack = [start]; grid[start] = 0;
    let minX = cols, minY = rows, maxX = 0, maxY = 0;
    while (stack.length) {
      const index = stack.pop()!, x = index % cols, y = Math.floor(index / cols);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && grid[ny * cols + nx]) { grid[ny * cols + nx] = 0; stack.push(ny * cols + nx); }
      }
    }
    regions.push({ x: minX * cell, y: minY * cell, width: Math.min(width, (maxX + 1) * cell) - minX * cell, height: Math.min(height, (maxY + 1) * cell) - minY * cell });
  }
  return regions;
}

/** Marks the pixels pixelmatch painted red in its output. */
function changedPixels({ data, width, height }: PNG): Uint8Array {
  const changed = new Uint8Array(width * height);
  for (let i = 0; i < changed.length; i++) changed[i] = data[i * 4] === 255 && data[i * 4 + 1] === 0 && data[i * 4 + 2] === 0 ? 1 : 0;
  return changed;
}

export async function diffImages(beforePath: string, afterPath: string, outPath: string, pixelThreshold: number, rects: MaskRect[] = []): Promise<DiffOutput> {
  const a = PNG.sync.read(await readFile(beforePath)), b = PNG.sync.read(await readFile(afterPath));
  const width = Math.max(a.width, b.width), height = Math.max(a.height, b.height);
  // Different fills so that area present in only one image always counts as changed.
  const left = pad(a, width, height, 0), right = pad(b, width, height, 255);
  for (const rect of rects) { paint(left, rect); paint(right, rect); }
  const out = new PNG({ width, height });
  const diffPixels = pixelmatch(left.data, right.data, out.data, width, height, { threshold: pixelThreshold, includeAA: false });
  await writeFile(outPath, PNG.sync.write(out));
  return { diffPixels, diffRatio: diffPixels / (width * height), regions: diffPixels ? findRegions(changedPixels(out), width, height) : [], width, height };
}
