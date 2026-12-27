// Regenerates the fixture's local images (run from src/worker so pngjs resolves).
import { PNG } from '../src/worker/node_modules/pngjs/lib/png.js';
import { writeFileSync, mkdirSync } from 'node:fs';
const dir = new URL('./demo-site/img/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, w, h] of [['landscape', 400, 200], ['square', 160, 160]]) {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) png.data.set([40, (x * 255 / w) | 0, (y * 255 / h) | 0, 255], (y * w + x) * 4);
  writeFileSync(new URL(`${name}.png`, dir), PNG.sync.write(png));
}
