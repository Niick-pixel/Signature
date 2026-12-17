import 'server-only';
/*
  Reading a TradingView snapshot on this machine: sharp for the pixels,
  Tesseract.js with its English data from node_modules (nothing is fetched).
  Pure logic lives in ./tvPosition.ts; this file only moves pixels and text.
*/
import path from 'node:path';
import sharp from 'sharp';
import { createWorker, PSM, type Worker } from 'tesseract.js';
import { agree, assemble, classifyPixel, findAxes, findTagRuns, parseToolLabel, tagValue, unmixTag,
  type PaneRead, type PositionRead, type Raster, type TagKind, type ToolLabel, type Word } from './tvPosition';

/** The English data, from the app's own node_modules (the standalone build carries it: next.config.ts). */
const langPath = () => process.env.SIGNATURE_TESSDATA ?? path.join(process.cwd(), 'node_modules', '@tesseract.js-data', 'eng', '4.0.0_best_int');

async function worker(): Promise<Worker> {
  return createWorker('eng', 1, { langPath: langPath(), cacheMethod: 'none', gzip: true, logger: () => {} });
}

type Block = { paragraphs: Array<{ lines: Array<{ words: Array<{ text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }> }> }> };
const wordsOf = (blocks: Block[] | null | undefined, scale: number, dx = 0, dy = 0): Word[] =>
  (blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((w) => ({
    text: w.text, confidence: w.confidence,
    x0: w.bbox.x0 / scale + dx, y0: w.bbox.y0 / scale + dy, x1: w.bbox.x1 / scale + dx, y1: w.bbox.y1 / scale + dy,
  })))));

const crop = (img: Raster, left: number, top: number, width: number, height: number): Raster => {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) data.set(img.data.subarray(((top + y) * img.width + left) * 3, ((top + y) * img.width + left + width) * 3), y * width * 3);
  return { width, height, data };
};

const inkPng = (ink: Uint8Array, w: number, h: number, scale: number, kernel: 'cubic' | 'lanczos3') =>
  sharp(Buffer.from(ink), { raw: { width: w, height: h, channels: 1 } })
    .resize({ width: w * scale, kernel })
    .extend({ top: 24, bottom: 24, left: 24, right: 24, background: '#ffffff' })
    .png().toBuffer();

/** Ways of enlarging a tag before reading it; their readings are pooled. */
const TAG_VARIANTS: Array<[number, 'cubic' | 'lanczos3']> = [[4, 'cubic'], [6, 'cubic'], [8, 'lanczos3']];

const LABEL_VARIANTS: Array<[number, 'cubic' | 'lanczos3']> = [[3, 'cubic'], [4, 'cubic'], [5, 'lanczos3']];

/** The teal box label(s) in the chart, away from the axes: wide rectangles of the target colour. */
function labelBoxes(img: Raster, axes: Array<{ xa: number; xb: number }>, minW: number): Array<{ x0: number; y0: number; x1: number; y1: number }> {
  const inAxis = (x: number) => axes.some((a) => x >= a.xa - 2 && x <= a.xb + 2);
  const rows: Array<Array<[number, number]>> = [];
  for (let y = 0; y < img.height; y++) {
    const runs: Array<[number, number]> = [];
    let s = -1, last = -1;
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 3;
      if (inAxis(x) || classifyPixel([img.data[i], img.data[i + 1], img.data[i + 2]]) !== 'target') continue;
      // the white letters break a row into pieces: bridge gaps up to 6 px
      if (s >= 0 && x - last > 6) { if (last - s + 1 >= minW) runs.push([s, last]); s = -1; }
      if (s < 0) s = x;
      last = x;
    }
    if (s >= 0 && last - s + 1 >= minW) runs.push([s, last]);
    rows.push(runs);
  }
  const boxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
  rows.forEach((runs, y) => runs.forEach(([a, b]) => {
    // join across the gap between the label's two lines (a few px of white letters)
    const box = boxes.find((bx) => bx.y1 >= y - 8 && a <= bx.x1 && b >= bx.x0);
    if (box) { box.x0 = Math.min(box.x0, a); box.x1 = Math.max(box.x1, b); box.y1 = y; } else boxes.push({ x0: a, y0: y, x1: b, y1: y });
  }));
  return boxes;
}

export async function readPositionTool(file: string): Promise<PositionRead & { ms: number }> {
  const t0 = Date.now();
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const img: Raster = { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
  const w = await worker();
  try {
    // 1. The axes: every price-shaped word on a doubled, grey copy.
    await w.setParameters({ tessedit_char_whitelist: '0123456789.,', tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '300' });
    const page = await sharp(file).greyscale().resize({ width: info.width * 2, kernel: 'cubic' }).png().toBuffer();
    const { data: pageRead } = await w.recognize(page, {}, { blocks: true });
    const words = wordsOf(pageRead.blocks as Block[] | null, 2);
    const axes = findAxes(words);
    if (process.env.SIGNATURE_OCR_DEBUG) console.error('[ocr] axes', JSON.stringify(axes), 'words', words.length);
    const labelH = words.length ? Math.max(6, median(words.map((x) => x.y1 - x.y0))) : 8;

    // 2. Each axis's tags, read three ways, kept only where the digits match the tag's height on the axis.
    await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
    const panes: PaneRead[] = [];
    for (const axis of axes) {
      const xa = Math.max(0, Math.round(axis.xa)), xb = Math.min(img.width - 1, Math.round(axis.xb));
      const tags: PaneRead['tags'] = {};
      for (const run of findTagRuns(img, xa, xb, Math.round(labelH * 0.6))) {
        const top = Math.max(0, run.y0 - 1), h = Math.min(img.height - top, run.y1 - run.y0 + 3);
        const c = crop(img, xa + 2, top, xb - xa - 3, h);
        const ink = unmixTag(c, run.kind);
        const reads: Array<number | null> = [];
        for (const [s, k] of TAG_VARIANTS) {
          const { data: r } = await w.recognize(await inkPng(ink, c.width, c.height, s, k));
          reads.push(tagValue(r.text, axis.decimals));
        }
        const est = axis.a + axis.b * ((run.y0 + run.y1) / 2);
        const tol = Math.abs(axis.b) * Math.max(4, (run.y1 - run.y0) / 2);
        const v = agree(reads, est, tol);
        if (process.env.SIGNATURE_OCR_DEBUG) console.error('[ocr]', run.kind, run.y0, run.y1, 'x', xa, xb, 'est', est.toFixed(1), 'tol', tol.toFixed(1), reads, '→', v);
        if (!(run.kind in tags) || tags[run.kind as TagKind] == null) tags[run.kind as TagKind] = v;
      }
      panes.push({ axis, tags });
    }

    // 3. The box label: "Open PnL: …, Qty: … / Risk/reward ratio: …".
    await w.setParameters({ tessedit_char_whitelist: '', tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const labels: ToolLabel[] = [];
    for (const b of labelBoxes(img, axes, Math.round(labelH * 5))) {
      const h = b.y1 - b.y0 + 1;
      if (process.env.SIGNATURE_OCR_DEBUG) console.error('[ocr] candidate box', b, 'labelH', labelH);
      if (h < labelH * 1.4 || h > labelH * 5) continue;
      const c = crop(img, b.x0, Math.max(0, b.y0 - 1), b.x1 - b.x0 + 1, Math.min(img.height - b.y0 + 1, h + 2));
      const ink = unmixTag(c, 'target');
      for (const [s, k] of LABEL_VARIANTS) {
        const { data: r } = await w.recognize(await inkPng(ink, c.width, c.height, s, k));
        if (process.env.SIGNATURE_OCR_DEBUG) console.error('[ocr] label', s, k, JSON.stringify(r.text));
        labels.push(parseToolLabel(r.text));
      }
    }
    return { ...assemble(panes, labels), ms: Date.now() - t0 };
  } finally {
    await w.terminate();
  }
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
}
