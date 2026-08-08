/**
 * Regenerate icons/icon-*.png from icons/icon.svg.
 *
 * The PNGs are committed so that `Load unpacked` works straight from a clone;
 * run `npm run icons` after editing the SVG.
 */
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'icons/icon.svg'));

for (const size of [16, 32, 48, 128]) {
  const out = path.join(root, `icons/icon-${size}.png`);
  await sharp(source, { density: 600 }).resize(size, size).png({ compressionLevel: 9 }).toFile(out);
  console.log(`wrote ${path.relative(root, out)}`);
}
