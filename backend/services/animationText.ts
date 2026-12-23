import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { fitAnimationBudget } from "./animation.js";
import { languageName, type TriageTask } from "./mediaTriage.js";
import { stripImageMetadata } from "../tools/imageMetadata.js";
import type { TokenUsage } from "./codexTask.js";

/**
 * Captions of an animated infographic, translated in every frame. The agent only says where
 * the captions are and what they mean (two small calls for all animations together); code
 * repaints them, so nothing is generated, the animation stays an animation and the picture
 * around the text does not change. Works on captions over a flat colour (bars, pills), which
 * is how these GIFs are made; anything else throws and follows the image-edit route.
 */
const FONT = "DejaVu Sans, Verdana, Arial, sans-serif";
const MAX_STATES = 40, MAX_OUTPUT = 7 * 1024 * 1024;
export interface Box { left: number; top: number; width: number; height: number }
type RGB = [number, number, number];
const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const far = (d: Buffer, i: number, c: RGB) => Math.max(Math.abs(d[i] - c[0]), Math.abs(d[i + 1] - c[1]), Math.abs(d[i + 2] - c[2]));

/** Reads one caption: its flat background, its ink and the free width around it. */
export function readCaption(rgb: Buffer, width: number, box: Box) {
  const at = (x: number, y: number) => (y * width + x) * 3;
  const bins = new Map<number, { n: number; sum: RGB }>();
  let total = 0;
  for (let y = box.top; y < box.top + box.height; y++)
    for (let x = box.left; x < box.left + box.width; x++) {
      const i = at(x, y), key = ((rgb[i] >> 4) << 8) | ((rgb[i + 1] >> 4) << 4) | (rgb[i + 2] >> 4);
      const bin = bins.get(key) || { n: 0, sum: [0, 0, 0] as RGB };
      bin.n++; for (let c = 0; c < 3; c++) bin.sum[c] += rgb[i + c];
      bins.set(key, bin); total++;
    }
  // Merge neighbouring bins into the most common colour: GIF dithering splits one colour.
  const top = [...bins.values()].sort((a, b) => b.n - a.n)[0];
  const paper = top.sum.map((v) => v / top.n) as RGB;
  // The caption sits on rows whose centre is paper; the ink is what stands out inside it.
  const isPaper = (x: number, y: number) => far(rgb, at(x, y), paper) <= 26;
  // GIF dithering/gradients split one background into several bins. Measure
  // the merged paper colour, just as the ink detector below does.
  let paperPixels = 0;
  for (let y = box.top; y < box.top + box.height; y++)
    for (let x = box.left; x < box.left + box.width; x++) if (isPaper(x, y)) paperPixels++;
  const flat = paperPixels / total;
  const flatRow = (y: number) => {
    let left = 0, right = 0;
    for (let x = 0; x < box.width; x++) { if (isPaper(box.left + x, y)) { left = x; break; } left = x; }
    for (let x = box.width - 1; x >= 0; x--) { if (isPaper(box.left + x, y)) { right = x; break; } }
    return { left, right };
  };
  // Free area: columns/rows connected to the paper, ignoring what lies beyond a pill's edge.
  const rows = Array.from({ length: box.height }, (_, y) => flatRow(box.top + y));
  let x0 = width, x1 = -1, y0 = box.top + box.height, y1 = -1, count = 0;
  let strongest = 0;
  const middle = rows[box.height >> 1];
  for (let y = box.top; y < box.top + box.height; y++) {
    const row = rows[y - box.top];
    // Rows whose paper starts far from the middle row's edge are a rounded corner or outside.
    if (row.right - row.left < (middle.right - middle.left) * 0.6) continue;
    for (let x = box.left + row.left; x <= box.left + row.right; x++) {
      const d = far(rgb, at(x, y), paper);
      if (d <= 40) continue;
      count++; strongest = Math.max(strongest, d);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  if (!count || y1 - y0 < 4 || x1 - x0 < 4) return { paper, ink: null as RGB | null, text: null as Box | null, free: null as Box | null, flat };
  let ink: RGB = [0, 0, 0], n = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = at(x, y);
    if (far(rgb, i, paper) >= strongest * 0.8) { ink = [ink[0] + rgb[i], ink[1] + rgb[i + 1], ink[2] + rgb[i + 2]]; n++; }
  }
  // Grow sideways while the caption's own rows stay plain paper.
  const plain = (x: number) => { for (let y = y0; y <= y1; y++) if (!isPaper(x, y)) return false; return true; };
  const height = rgb.length / 3 / width;
  let left = x0, right = x1;
  while (left > 0 && plain(left - 1)) left--;
  while (right < width - 1 && plain(right + 1)) right++;
  let up = y0, down = y1;
  const plainRow = (y: number) => { for (let x = x0; x <= x1; x++) if (!isPaper(x, y)) return false; return true; };
  while (up > 0 && plainRow(up - 1)) up--;
  while (down < height - 1 && plainRow(down + 1)) down++;
  return {
    paper, ink: ink.map((v) => Math.round(v / n)) as RGB, flat,
    text: { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 },
    free: { left, top: up, width: right - left + 1, height: down - up + 1 },
  };
}
const drawing = (text: string, size: number, colour: string) => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(size * (text.length + 2))}" height="${Math.ceil(size * 2)}"><text x="${size}" y="${size * 1.4}" font-family="${FONT}" font-weight="bold" font-size="${size}" fill="${colour}">${xml(text)}</text></svg>`);
async function inked(text: string, size: number, colour = "#000000") {
  const { data, info } = await sharp(drawing(text, size, colour)).trim({ background: "#00000000", threshold: 1 }).png().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
/** The translated caption as a patch: plain paper with the new text, same size and colour. */
export async function captionPatch(read: ReturnType<typeof readCaption>, source: string, translation: string) {
  const { text, free, ink, paper } = read;
  if (!text || !free || !ink) return null;
  const rough = await inked(source.trim() || translation, 100);
  const size = (text.height / rough.height) * 100;
  const colour = `rgb(${ink.join(",")})`;
  const margin = Math.max(3, Math.round(free.width * 0.03));
  let drawn = await inked(translation.trim(), size, colour);
  const room = free.width - 2 * margin;
  if (drawn.width > room) drawn = await inked(translation.trim(), (size * room) / drawn.width * 0.99, colour);
  // Centred where the original was centred, moved only as much as the free width asks.
  const centre = text.left + text.width / 2;
  const x = Math.round(Math.min(Math.max(centre - drawn.width / 2, free.left + margin), free.left + free.width - margin - drawn.width));
  const y = Math.round(Math.min(Math.max(text.top + text.height / 2 - drawn.height / 2, free.top), free.top + free.height - drawn.height));
  const left = Math.max(free.left, Math.min(text.left - 2, x)), right = Math.min(free.left + free.width, Math.max(text.left + text.width + 2, x + drawn.width));
  const top = Math.max(free.top, Math.min(text.top - 2, y)), bottom = Math.min(free.top + free.height, Math.max(text.top + text.height + 2, y + drawn.height));
  if (x < left || y < top || x + drawn.width > right || y + drawn.height > bottom) throw Error("A legenda traduzida não cabe na zona lisa.");
  const area: Box = { left, top, width: right - left, height: bottom - top };
  const image = await sharp({ create: { width: area.width, height: area.height, channels: 3, background: { r: Math.round(paper[0]), g: Math.round(paper[1]), b: Math.round(paper[2]) } } })
    .composite([{ input: drawn.data, left: x - left, top: y - top }]).png().toBuffer();
  return { area, image };
}

interface Loaded { file: string; bytes: Buffer; width: number; height: number; count: number; delay: number[]; loop: number }
async function load(file: string): Promise<Loaded> {
  const bytes = await fitAnimationBudget(await readFile(file));
  const meta = await sharp(bytes, { animated: true }).metadata();
  const count = meta.pages ?? 1;
  return { file, bytes, width: meta.width!, height: meta.pageHeight ?? meta.height!, count, loop: meta.loop ?? 0, delay: Array.from({ length: count }, (_, i) => meta.delay?.[i] ?? 100) };
}
const frame = (a: Loaded, i: number) => sharp(a.bytes, { page: i, pages: 1 }).flatten({ background: "#ffffff" }).removeAlpha().raw().toBuffer();

interface Region { animation: number; box: Box; states: { frame: number; thumb: Buffer }[]; byFrame: number[] }
/** Groups the frames that show the same caption (a counter has one state per number). */
async function regionStates(a: Loaded, animation: number, boxes: Box[]): Promise<Region[]> {
  const regions = boxes.map((box): Region => ({ animation, box, states: [], byFrame: [] }));
  for (let f = 0; f < a.count; f++) {
    const rgb = await frame(a, f);
    for (const r of regions) {
      const thumb = await sharp(rgb, { raw: { width: a.width, height: a.height, channels: 3 } }).extract(r.box).resize(96, 24, { fit: "fill" }).greyscale().raw().toBuffer();
      const difference = (o: Buffer) => { let worst = 0, sum = 0; for (let i = 0; i < thumb.length; i++) { const d = Math.abs(thumb[i] - o[i]); sum += d; worst += d > 45 ? 1 : 0; } return sum / thumb.length > 5 || worst > thumb.length * 0.004; };
      let state = r.states.findIndex((s) => !difference(s.thumb));
      if (state < 0) { if (r.states.length >= MAX_STATES) throw Error("A legenda muda demasiado para ser traduzida por código."); state = r.states.push({ frame: f, thumb }) - 1; }
      r.byFrame.push(state);
    }
  }
  return regions;
}

/** Translates the captions of the animations; returns the finished files by input path.
 *  An animation that does not fit (moving brand, text over a picture) is left out with its reason. */
export async function translateAnimations(options: {
  files: { source: string; target: string }[];
  workDir: string;
  locale: string;
  brand: string;
  schemas: { boxes: string; states: string };
  task: TriageTask;
}) {
  const { files, workDir } = options;
  const done = new Map<string, string>(), unchanged = new Set<string>(), skipped = new Map<string, string>();
  let usage: TokenUsage | null = null;
  const spend = (u: TokenUsage | null) => { if (u) usage = { inputTokens: (usage?.inputTokens ?? 0) + u.inputTokens, cachedInputTokens: (usage?.cachedInputTokens ?? 0) + u.cachedInputTokens, outputTokens: (usage?.outputTokens ?? 0) + u.outputTokens }; };
  if (!files.length) return { done, unchanged, skipped, usage };
  await mkdir(workDir, { recursive: true });
  const animations = await Promise.all(files.map((f) => load(f.source)));
  // 1. Where are the captions? Four moments of each animation, side by side.
  const sheets: string[] = [];
  for (const [n, a] of animations.entries()) {
    const w = 640, h = Math.round((a.height / a.width) * w);
    const layers = await Promise.all([0, 1, 2, 3].map(async (k) => ({ input: await sharp(await frame(a, Math.round((k * (a.count - 1)) / 3)), { raw: { width: a.width, height: a.height, channels: 3 } }).resize(w, h).png().toBuffer(), left: (k % 2) * (w + 10), top: Math.floor(k / 2) * (h + 10) })));
    const file = path.join(workDir, `animation-${n + 1}.png`);
    await sharp({ create: { width: 2 * w + 10, height: 2 * h + 10, channels: 3, background: "#ff00ff" } }).composite(layers).png().toFile(file);
    sheets.push(file);
  }
  const language = languageName(options.locale);
  const found = await options.task(
    `Each attached image shows four moments of ONE animation (2x2, separated by magenta lines; image 1 = animation 1, and so on; ${files.length} animations). Find every place where the animation shows readable words or a changing counter, in ANY of the four moments. Return for each animation one box per place, in thousandths (0-1000) of ONE frame, not of the 2x2 sheet: left, top, right, bottom. A place keeps one box even when its text or colour changes between moments; make the box cover the whole coloured bar or pill that holds the text, and never merge two places. brandVisible=true only for a visible competitor brand name or logo requiring visual replacement. An unbranded product, denture, person or anatomical diagram is false: preserve it and translate its captions. Do not create or edit files. Return JSON only.`,
    workDir, options.schemas.boxes, false, undefined, sheets, 10);
  spend(found.usage);
  const regions: Region[] = [];
  for (const [n, a] of animations.entries()) {
    const answer = (found.result?.animations ?? []).find((x: any) => x.n === n + 1);
    try {
      if (!answer) throw Error("o agente não descreveu esta animação");
      if (answer.brandVisible) throw Error("mostra uma marca ou logótipo que exige edição visual");
      if (!answer.boxes.length) throw Error("sem legendas legíveis");
      const boxes = answer.boxes.map((b: any): Box => {
        const px = (v: number, size: number) => Math.min(size, Math.max(0, Math.round((v / 1000) * size)));
        const left = px(b.left, a.width), top = px(b.top, a.height), width = px(b.right, a.width) - left, height = px(b.bottom, a.height) - top;
        if (width < 12 || height < 8) throw Error("zona de legenda inválida");
        return { left, top, width, height };
      });
      regions.push(...(await regionStates(a, n, boxes)));
    } catch (e) { skipped.set(files[n].source, (e as Error).message); }
  }
  // 2. What does each caption say, and in the target language? One numbered list.
  const active = regions.filter((r) => !skipped.has(files[r.animation].source));
  const states = active.flatMap((r) => r.states.map((s, i) => ({ r, i, s })));
  if (!states.length) return { done, unchanged, skipped, usage };
  const listed: string[] = [];
  const PER = 40, W = 620, H = 64;
  for (let start = 0; start < states.length; start += PER) {
    const group = states.slice(start, start + PER);
    const layers = await Promise.all(group.flatMap((x, k) => {
      const a = animations[x.r.animation], left = (k % 2) * (W + 20), top = Math.floor(k / 2) * (H + 10);
      return [
        Promise.resolve({ input: Buffer.from(`<svg width="60" height="${H}"><rect width="100%" height="100%" fill="#111"/><text x="6" y="40" font-family="Arial" font-size="24" fill="#ffd400">${start + k + 1}</text></svg>`), left, top }),
        (async () => ({ input: await sharp(await frame(a, x.s.frame), { raw: { width: a.width, height: a.height, channels: 3 } }).extract(x.r.box).resize(W - 60, H, { fit: "contain", background: "#ffffff" }).png().toBuffer(), left: left + 60, top }))(),
      ];
    }));
    const file = path.join(workDir, `captions-${listed.length + 1}.png`);
    await sharp({ create: { width: 2 * W + 20, height: Math.ceil(group.length / 2) * (H + 10), channels: 3, background: "#cccccc" } }).composite(layers).png().toFile(file);
    listed.push(file);
  }
  const read = await options.task(
    `The attached sheets list ${states.length} numbered captions from animated infographics. For every number return source (the exact text shown, "" when there is no readable text) and translation: natural, equally short ${language} for the market ${options.locale}; captions that repeat with another number keep the same wording. Keep numbers and punctuation. A competitor brand becomes ${options.brand}. If a caption is already in ${language}, repeat it. Return exactly one entry per number. Do not create or edit files. JSON only.`,
    workDir, options.schemas.states, false, undefined, listed, 10);
  spend(read.usage);
  const words = new Map<number, { source: string; translation: string }>((read.result?.states ?? []).map((s: any) => [s.n, s]));
  // 3. Repaint, by code.
  for (const [n, a] of animations.entries()) {
    const { source, target } = files[n];
    if (skipped.has(source)) continue;
    try {
      const mine = active.filter((r) => r.animation === n);
      const patches = new Map<Region, (Awaited<ReturnType<typeof captionPatch>>)[]>();
      for (const r of mine) {
        const list = [];
        for (const [i, s] of r.states.entries()) {
          const said = words.get(states.findIndex((x) => x.r === r && x.i === i) + 1);
          if (!said) throw Error("falta a tradução de uma legenda");
          if (!said.source.trim() || said.source.trim() === said.translation.trim()) { list.push(null); continue; }
          if (!said.translation.trim()) throw Error("legenda sem tradução");
          const caption = readCaption(await frame(a, s.frame), a.width, r.box);
          if (caption.flat < 0.3 || !caption.text) throw Error(`texto sobre imagem, sem fundo liso (região ${JSON.stringify(r.box)}, frame ${s.frame}, plano ${caption.flat})`);
          list.push(await captionPatch(caption, said.source, said.translation));
        }
        patches.set(r, list);
      }
      if ([...patches.values()].every((list) => list.every((p) => !p))) { unchanged.add(source); continue; }
      const frames: Buffer[] = [];
      for (let f = 0; f < a.count; f++) {
        const layers = mine.flatMap((r) => { const p = patches.get(r)![r.byFrame[f]]; return p ? [{ input: p.image, left: p.area.left, top: p.area.top }] : []; });
        frames.push(await sharp(await frame(a, f), { raw: { width: a.width, height: a.height, channels: 3 } }).composite(layers).webp({ lossless: true, effort: 0 }).toBuffer());
      }
      let output = await sharp(frames, { join: { animated: true } }).gif({ delay: a.delay, loop: a.loop, keepDuplicateFrames: true }).toBuffer();
      for (let w = a.width; output.length > MAX_OUTPUT && w > 480; ) {
        w = Math.max(480, Math.round(w * Math.sqrt(MAX_OUTPUT / output.length) * 0.95));
        const small = await Promise.all(frames.map((x) => sharp(x).resize(w).webp({ lossless: true, effort: 0 }).toBuffer()));
        output = await sharp(small, { join: { animated: true } }).gif({ delay: a.delay, loop: a.loop, keepDuplicateFrames: true }).toBuffer();
      }
      const final = await sharp(output, { animated: true }).metadata();
      if (final.pages !== a.count) throw Error("a montagem não preservou os fotogramas");
      await writeFile(target, stripImageMetadata(output), { flag: "wx" });
      done.set(source, target);
    } catch (e) { skipped.set(source, (e as Error).message); }
  }
  return { done, unchanged, skipped, usage };
}
