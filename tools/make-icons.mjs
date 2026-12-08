// Renders public/icons/icon.svg to the PNG sizes the manifest needs. Run: node tools/make-icons.mjs
import sharp from 'sharp';
const svg = new URL('../public/icons/icon.svg', import.meta.url).pathname;
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  await sharp(svg, { density: 300 }).resize(size, size).png().toFile(new URL(`../public/icons/${name}`, import.meta.url).pathname);
}
