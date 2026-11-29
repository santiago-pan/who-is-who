/**
 * Builds labelled contact sheets of the generated portraits for checking each image
 * against its attributes by eye.
 *
 *   node scripts/portrait-sheet.mjs [outDir] [id ...]
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const root = join(import.meta.dirname, '..');
const [outDir = join(root, 'art/sheets'), ...only] = process.argv.slice(2);
const { id, characters } = JSON.parse(
  readFileSync(join(root, 'src/games/who-is-who/characters/classic.json'), 'utf8'),
);
const list = only.length ? characters.filter((c) => only.includes(c.id)) : characters;
const TILE = 512;
const LABEL = 76;
const COLS = 3;
const PER_SHEET = 6;
mkdirSync(outDir, { recursive: true });

const label = (c) => {
  const a = c.attributes;
  const extras = [a.glasses && 'GLASSES', a.hat && 'HAT', a.freckles && 'FRECKLES', a.earrings && 'EARRINGS', a.facialHair !== 'none' && a.facialHair.toUpperCase()].filter(Boolean);
  return [
    `${c.name} · ${a.gender} · ${a.hairColor} ${a.hairStyle} hair · ${a.eyeColor} eyes · ${a.clothingColor} top`,
    extras.length ? extras.join(' + ') : 'no glasses, hat, freckles, earrings or facial hair',
  ];
};

for (let start = 0, n = 1; start < list.length; start += PER_SHEET, n++) {
  const group = list.slice(start, start + PER_SHEET);
  const rows = Math.ceil(group.length / COLS);
  const composites = [];
  for (const [i, c] of group.entries()) {
    const left = (i % COLS) * TILE;
    const top = Math.floor(i / COLS) * (TILE + LABEL);
    const image = await sharp(join(root, 'art/portraits', id, `${c.id}.webp`)).resize(TILE, TILE).toBuffer();
    const [l1, l2] = label(c);
    const svg = `<svg width="${TILE}" height="${LABEL}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fff"/><text x="8" y="28" font-family="Helvetica" font-size="17" font-weight="700" fill="#111">${l1}</text><text x="8" y="56" font-family="Helvetica" font-size="17" fill="#b00">${l2}</text></svg>`;
    composites.push({ input: image, left, top }, { input: Buffer.from(svg), left, top: top + TILE });
  }
  const file = join(outDir, `sheet-${n}.jpg`);
  await sharp({ create: { width: COLS * TILE, height: rows * (TILE + LABEL), channels: 3, background: '#fff' } })
    .composite(composites)
    .jpeg({ quality: 88 })
    .toFile(file);
  console.log(file);
}
