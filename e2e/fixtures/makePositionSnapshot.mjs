/*
  A synthetic TradingView-style snapshot for the browser check: a price axis,
  the Long Position tool's three tags (teal target, grey entry, orange stop) and
  its box label. Drawn here, so no real chart (and no account name) is in the repo.
*/
import sharp from 'sharp';

export async function makePositionSnapshot(file, { entry = 25952.4, stop = 25882.8, target = 26091.7, label = 'Closed PnL: 139.3, Qty: 2' } = {}) {
  const W = 1200, H = 640, step = 50, pxPer = 1.6; // a label every 50 points, 80 px apart
  const hi = 26200; // price at y = 40
  const yOf = (p) => 40 + (hi - p) * pxPer;
  const fmt = (p) => p.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const axis = [];
  for (let p = hi; yOf(p) < H - 20; p -= step) axis.push(`<text x="1158" y="${yOf(p) + 4}" text-anchor="end" font-family="DejaVu Sans, Arial" font-size="11" fill="#131722">${fmt(p)}</text>`);
  const tag = (p, fill) => `<rect x="1104" y="${yOf(p) - 8}" width="58" height="16" fill="${fill}"/><text x="1158" y="${yOf(p) + 4}" text-anchor="end" font-family="DejaVu Sans, Arial" font-size="11" fill="#ffffff">${fmt(p)}</text>`;
  const bx = 600, by0 = yOf(target), by1 = yOf(stop), ey = yOf(entry);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect width="${W}" height="${H}" fill="#fdf8f0"/>
    <rect x="${bx}" y="${by0}" width="200" height="${ey - by0}" fill="#a2d5d8"/>
    <rect x="${bx}" y="${ey}" width="200" height="${by1 - ey}" fill="#f5d2bc"/>
    <line x1="1100" y1="0" x2="1100" y2="${H}" stroke="#e0e3eb"/>
    ${axis.join('')}
    ${tag(target, '#32afba')}${tag(entry, '#82807e')}${tag(stop, '#ed7e3a')}
    <rect x="${bx + 20}" y="${ey - 30}" width="150" height="30" rx="3" fill="#32afba"/>
    <text x="${bx + 95}" y="${ey - 18}" text-anchor="middle" font-family="DejaVu Sans, Arial" font-size="10.5" fill="#ffffff">${label}</text>
    <text x="${bx + 95}" y="${ey - 5}" text-anchor="middle" font-family="DejaVu Sans, Arial" font-size="10.5" fill="#ffffff">Risk/reward ratio: ${(Math.abs(target - entry) / Math.abs(entry - stop)).toFixed(2).replace(/\.?0+$/, '')}</text>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
  return file;
}
