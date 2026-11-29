/**
 * Shrinks the generated originals (art/portraits/<collection>/*.webp, 1024px) into the
 * files the game ships (public/portraits/<collection>/*.webp, 512px).
 *
 *   node scripts/optimize-portraits.mjs
 */
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const root = join(import.meta.dirname, '..');
const source = join(root, 'art/portraits');
let total = 0;

for (const collection of readdirSync(source)) {
  const from = join(source, collection);
  if (!statSync(from).isDirectory()) continue;
  const to = join(root, 'public/portraits', collection);
  mkdirSync(to, { recursive: true });
  for (const file of readdirSync(from).filter((name) => name.endsWith('.webp'))) {
    const out = join(to, file);
    await sharp(join(from, file)).resize(512, 512, { fit: 'cover' }).webp({ quality: 82 }).toFile(out);
    total += statSync(out).size;
    console.log(`${collection}/${file}  ${(statSync(out).size / 1024).toFixed(0)} kB`);
  }
}
console.log(`Total: ${(total / 1024).toFixed(0)} kB`);
