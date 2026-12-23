import sharp from "sharp";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { stripImageMetadata } from "../tools/imageMetadata.js";

export type FrameEditor = (
  source: string,
  target: string,
  index: number,
  total: number,
) => Promise<boolean>;
export const MAX_ANIMATION_PIXELS = 160_000_000;

/**
 * A long, large animation (e.g. 1080×1080×158 frames, Signals Remover 2026-12-19) is
 * scaled down just enough to fit the local processing budget instead of failing the whole
 * batch. Deterministic: the batch frame and the later rebuild get the same dimensions.
 */
export async function fitAnimationBudget(bytes: Buffer): Promise<Buffer> {
  const meta = await sharp(bytes, { animated: true, limitInputPixels: false }).metadata();
  const count = meta.pages ?? 1, width = meta.width!, height = meta.pageHeight ?? meta.height!;
  if (count < 2 || width * height * count <= MAX_ANIMATION_PIXELS) return bytes;
  const scale = Math.sqrt((MAX_ANIMATION_PIXELS * 0.95) / (width * height * count));
  const resized = sharp(bytes, { animated: true, limitInputPixels: false }).resize({ width: Math.max(16, Math.floor(width * scale)) });
  return meta.format === "webp" ? resized.webp({ lossless: true }).toBuffer() : resized.gif({keepDuplicateFrames:true}).toBuffer();
}
export interface StaticRegion {
  left: number;
  top: number;
  width: number;
  height: number;
}
export type AnimationReviewer = (
  firstFrame: string,
  sheets: string[],
  width: number,
  height: number,
  count: number,
) => Promise<StaticRegion[]>;
const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

// Decode composited full frames, not GIF sub-rectangles. Keep all work outside the product.
export async function adaptAnimation(
  source: string,
  target: string,
  workDir: string,
  edit: FrameEditor,
  review?: AnimationReviewer,
  useAllEdits = false,
  allowLocalizedOverlay = false,
) {
  const original = await fitAnimationBudget(await readFile(source));
  const meta = await sharp(original, { animated: true }).metadata();
  const count = meta.pages ?? 1,
    width = meta.width!,
    height = meta.pageHeight ?? meta.height!;
  if (count < 2 || !["gif", "webp"].includes(meta.format!))
    throw Error("Animação GIF/WebP válida em falta.");
  if (width * height * count > MAX_ANIMATION_PIXELS)
    throw Error(
      "Animação demasiado grande para processamento local nesta execução.",
    );
  const delay = Array.from({ length: count }, (_, i) => meta.delay?.[i] ?? 100);
  const loop = meta.loop ?? 1;
  await mkdir(workDir, { recursive: true });
  const rawHashes: string[] = [],
    frames: string[] = [];
  for (let index = 0; index < count; index++) {
    const raw = await sharp(original, { page: index, pages: 1 })
      .ensureAlpha()
      .raw()
      .toBuffer();
    rawHashes.push(hash(raw));
    const frame = path.join(workDir, `frame-${index}.webp`);
    await writeFile(
      frame,
      await sharp(raw, { raw: { width, height, channels: 4 } })
        .webp({ lossless: true })
        .toBuffer(),
    );
    frames.push(frame);
  }
  await writeFile(
    path.join(workDir, "animation.json"),
    JSON.stringify(
      { sourceHash: hash(original), width, height, count, delay, loop, frames },
      null,
      2,
    ),
  );
  let plannedRegions: StaticRegion[] = [];
  if (review) {
    const planFile = path.join(workDir, "regions.json");
    try {
      plannedRegions = JSON.parse(await readFile(planFile, "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      const sheets: string[] = [];
      for (let offset = 0; offset < frames.length; offset += 16) {
        const thumbnails = await Promise.all(
          frames.slice(offset, offset + 16).map(async (file, i) => {
            const thumbnail = await sharp(await readFile(file))
              .resize(192, 192, { fit: "contain", background: "#eeeeee" })
              .toBuffer();
            const label = Buffer.from(
              `<svg width="192" height="24"><rect width="192" height="24" fill="white"/><text x="8" y="17" font-size="14">Frame ${offset + i + 1}</text></svg>`,
            );
            return sharp(thumbnail)
              .extend({
                top: 24,
                bottom: 0,
                left: 0,
                right: 0,
                background: "white",
              })
              .composite([{ input: label, left: 0, top: 0 }])
              .webp()
              .toBuffer();
          }),
        );
        const sheet = path.join(workDir, `sheet-${offset}.webp`);
        await writeFile(
          sheet,
          await sharp(thumbnails, { join: { across: 4 } })
            .webp()
            .toBuffer(),
        );
        sheets.push(sheet);
      }
      plannedRegions = await review(frames[0], sheets, width, height, count);
    }
    if (!Array.isArray(plannedRegions))
      throw Error("Plano da animação inválido.");
    for (const region of plannedRegions) {
      if (
        ![region.left, region.top, region.width, region.height].every(
          Number.isInteger,
        ) ||
        region.left < 0 ||
        region.top < 0 ||
        region.width < 1 ||
        region.height < 1 ||
        region.left + region.width > width ||
        region.top + region.height > height
      )
        throw Error("Zona de edição fora dos limites da animação.");
      const firstRaw = await sharp(await readFile(frames[0]))
        .ensureAlpha().raw().toBuffer();
      for (const file of frames.slice(1)) {
        const frame = await sharp(await readFile(file))
          .ensureAlpha().raw().toBuffer();
        for (let y = region.top; y < region.top + region.height; y++) {
          const start = (y * width + region.left) * 4;
          if (
            !frame
              .subarray(start, start + region.width * 4)
              .equals(firstRaw.subarray(start, start + region.width * 4))
          )
            throw Error(
              "A zona indicada move-se na animação. É necessário rever o plano antes de gerar imagens.",
            );
        }
      }
    }
    await writeFile(planFile, JSON.stringify(plannedRegions));
  }
  const editedFrames: Buffer[] = [];
  const cache = new Map<string, Buffer>();
  let invariantMask: Uint8Array | null = null;
  let patch: Buffer | null = null;
  for (let index = 0; index < count; index++) {
    const sourceRaw = await sharp(await readFile(frames[index]))
      .ensureAlpha().raw().toBuffer();
    if (index > 0 && invariantMask && patch) {
      const pixels = Buffer.from(sourceRaw);
      applyPatch(pixels, patch, invariantMask);
      editedFrames.push(
        await sharp(pixels, { raw: { width, height, channels: 4 } })
          .webp({ lossless: true })
          .toBuffer(),
      );
      continue;
    }
    const key = hash(sourceRaw);
    let result = cache.get(key);
    if (!result) {
      const destination = path.join(workDir, `edited-${key}.webp`);
      try {
        result = await readFile(destination);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
      if (!result) {
        if (!(await edit(frames[index], destination, index, count)))
          throw Error(
            `Frame ${index + 1}/${count} pendente; a animação original foi preservada.`,
          );
        result = await readFile(destination);
      }
      const editedMeta = await sharp(result).metadata();
      if (
        editedMeta.format !== "webp" ||
        editedMeta.width !== width ||
        editedMeta.height !== height ||
        (editedMeta.pages ?? 1) !== 1
      )
        throw Error(`O frame ${index + 1} tem dimensões ou formato inválidos.`);
      cache.set(key, result);
    }
    editedFrames.push(result);
    if (index === 0 && !useAllEdits) {
      const editedRaw = await sharp(result).ensureAlpha().raw().toBuffer();
      const mask = new Uint8Array(width * height);
      let changed = 0,
        left = width,
        top = height,
        right = -1,
        bottom = -1,
        invariant = true;
      for (let p = 0; p < mask.length; p++) {
        const x = p % width,
          y = Math.floor(p / width);
        const region = plannedRegions.find(
          (r) =>
            x >= r.left &&
            x < r.left + r.width &&
            y >= r.top &&
            y < r.top + r.height,
        );
        if (plannedRegions.length && !region) continue;
        if (
          !sourceRaw
            .subarray(p * 4, p * 4 + 4)
            .equals(editedRaw.subarray(p * 4, p * 4 + 4))
        ) {
          mask[p] = region
            ? Math.round(
                255 *
                  Math.min(
                    1,
                    (Math.min(
                      x - region.left,
                      y - region.top,
                      region.left + region.width - 1 - x,
                      region.top + region.height - 1 - y,
                    ) +
                      1) /
                      3,
                  ),
              )
            : 255;
          changed++;
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x);
          bottom = Math.max(bottom, y);
        }
      }
      if (!changed)
        throw Error(
          "O frame editado não contém alterações; animação não marcada como concluída.",
        );
      // Tiny corner wordmarks can sit over moving footage. Apply only their
      // changed pixels to every frame, leaving all other animation untouched.
      const localizedOverlay = allowLocalizedOverlay &&
        changed <= mask.length * 0.01 &&
        (right - left + 1) * (bottom - top + 1) <= mask.length * 0.02 &&
        bottom < height * 0.2 &&
        (left < width * 0.25 || right > width * 0.75);
      if (localizedOverlay) invariant = true;
      // Reuse ONE edit only when every changed pixel is constant throughout the complete source animation.
      for (const file of localizedOverlay ? [] : frames.slice(1)) {
        const frame = await sharp(await readFile(file))
          .ensureAlpha().raw().toBuffer();
        for (let p = 0; p < mask.length; p++)
          if (
            mask[p] &&
            !frame
              .subarray(p * 4, p * 4 + 4)
              .equals(sourceRaw.subarray(p * 4, p * 4 + 4))
          ) {
            invariant = false;
            break;
          }
        if (!invariant) break;
      }
      if (invariant) {
        invariantMask = mask;
        patch = editedRaw;
        if (plannedRegions.length) {
          const pixels = Buffer.from(sourceRaw);
          applyPatch(pixels, patch, mask);
          editedFrames[0] = await sharp(pixels, {
            raw: { width, height, channels: 4 },
          })
            .webp({ lossless: true })
            .toBuffer();
        }
      }
    }
  }
  if (
    new Set(rawHashes).size > 1 &&
    new Set(editedFrames.map(hash)).size < 2
  )
    throw Error("A edição removeu o movimento da animação.");
  const output =
    meta.format === "gif"
      ? await sharp(editedFrames, { join: { animated: true } })
          .gif({
            delay,
            loop,
            keepDuplicateFrames: true,
            interFrameMaxError: 0,
            interPaletteMaxError: 0,
          })
          .toBuffer()
      : await muxWebp(editedFrames, width, height, delay, loop);
  const final = await sharp(output, { animated: true }).metadata();
  if (
    final.width !== width ||
    final.pageHeight !== height ||
    final.pages !== count ||
    JSON.stringify(final.delay) !== JSON.stringify(delay) ||
    (final.loop ?? 1) !== loop
  )
    throw Error(
      "A montagem não preservou frames, dimensões, tempos ou repetição.",
    );
  await writeFile(target, stripImageMetadata(output), { flag: "wx" });
}

/** Pixels set in the (2r+1)² window around each pixel: all (erode) or any (dilate). */
function morph(mask: Uint8Array, width: number, height: number, r: number, all: boolean) {
  const sum = new Int32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0, row = 0; x < width; x++) {
      row += mask[y * width + x] ? 1 : 0;
      sum[(y + 1) * (width + 1) + x + 1] = sum[y * (width + 1) + x + 1] + row;
    }
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(width, x + r + 1), y1 = Math.min(height, y + r + 1);
      const n = sum[y1 * (width + 1) + x1] - sum[y0 * (width + 1) + x1] - sum[y1 * (width + 1) + x0] + sum[y0 * (width + 1) + x0];
      out[y * width + x] = (all ? n === (x1 - x0) * (y1 - y0) : n > 0) ? 1 : 0;
    }
  return out;
}

export interface TransferReport { regions: number; area: number; moving: number }

/**
 * Brings a still edit of an animation's first frame (e.g. our product in place of the
 * competitor's) into every frame, without any new image generation. An image edit
 * redraws the whole frame slightly; only its solid changed areas are the edit. They are
 * reused when, in the source animation, those areas stay still (at most `maxMoving` of
 * their pixels change). Otherwise it throws and the caller keeps the still image.
 */
export async function transferEditToAnimation(source: string, edited: string, target: string, maxMoving = 0.03): Promise<TransferReport> {
  const original = await fitAnimationBudget(await readFile(source));
  const meta = await sharp(original, { animated: true }).metadata();
  const count = meta.pages ?? 1, width = meta.width!, height = meta.pageHeight ?? meta.height!;
  if (count < 2 || !["gif", "webp"].includes(meta.format!)) throw Error("Animação GIF/WebP válida em falta.");
  if (width * height * count > MAX_ANIMATION_PIXELS) throw Error("Animação demasiado grande para processamento local nesta execução.");
  const delay = Array.from({ length: count }, (_, i) => meta.delay?.[i] ?? 100);
  const loop = meta.loop ?? 1;
  const frame = (i: number) => sharp(original, { page: i, pages: 1 }).ensureAlpha().raw().toBuffer();
  const first = await frame(0);
  const patch = await sharp(await readFile(edited)).resize(width, height, { fit: "fill" }).ensureAlpha().raw().toBuffer();
  const n = width * height;
  const delta = (a: Buffer, b: Buffer, p: number) => Math.max(Math.abs(a[p * 4] - b[p * 4]), Math.abs(a[p * 4 + 1] - b[p * 4 + 1]), Math.abs(a[p * 4 + 2] - b[p * 4 + 2]));
  // Edited areas: where strong differences are dense (lettering, a replaced product), not the
  // thin lines left by redrawing the rest of the frame.
  const strong = new Uint8Array(n);
  for (let p = 0; p < n; p++) strong[p] = delta(first, patch, p) > 40 ? 1 : 0;
  const w = Math.max(3, Math.round(Math.min(width, height) / 40));
  const mask = density(strong, width, height, w, 0.3);
  const r = Math.max(2, Math.round(Math.min(width, height) / 200));
  // Pixels that never change in the source animation.
  const still = new Uint8Array(n).fill(1);
  const frames: Buffer[] = [first];
  for (let i = 1; i < count; i++) {
    const f = await frame(i);
    frames.push(f);
    for (let p = 0; p < n; p++) if (still[p] && delta(f, first, p) > 12) still[p] = 0;
  }
  // Connected dense areas. Each must stay still in the source animation: an area that moves
  // could hold the competitor's brand, so then the caller keeps the still image.
  const label = new Int32Array(n).fill(-1);
  const solid = new Uint8Array(n);
  let regions = 0, moving = 0;
  for (let p = 0; p < n; p++) {
    if (!mask[p] || label[p] >= 0) continue;
    const stack = [p], pixels: number[] = [];
    label[p] = p;
    while (stack.length) {
      const q = stack.pop()!;
      pixels.push(q);
      const x = q % width;
      for (const s of [q - width, q + width, x > 0 ? q - 1 : -1, x < width - 1 ? q + 1 : -1])
        if (s >= 0 && s < n && mask[s] && label[s] < 0) { label[s] = p; stack.push(s); }
    }
    if (pixels.length < n * 0.0002) continue;
    const share = pixels.filter((q) => !still[q]).length / pixels.length;
    moving = Math.max(moving, share);
    if (share > maxMoving) throw Error(`A zona editada move-se na animação (${(share * 100).toFixed(1)}% dos píxeis).`);
    regions++;
    for (const q of pixels) solid[q] = 1;
  }
  if (!regions) throw Error("O frame editado não tem uma zona de edição clara.");
  // Smaller or thinner edits (e.g. a small product inside an animated inset): applied where
  // the source stays still; whatever is left is caught by the safety check below.
  const loose = density(strong, width, height, w, 0.2);
  for (let p = 0; p < n; p++) if (loose[p] && still[p]) solid[p] = 1;
  // Grow each area (to include the whole lettering), only into pixels that stay still.
  const reach = morph(solid, width, height, 2 * w, false);
  for (let p = 0; p < n; p++) if (reach[p] && still[p]) solid[p] = 1;
  let area = 0;
  for (const v of solid) area += v;
  // Soft edge: grow the areas a little and blur the mask.
  const grown = morph(solid, width, height, r, false);
  const soft = await sharp(Buffer.from(grown.map((v) => v * 255)), { raw: { width, height, channels: 1 } }).blur(Math.max(1, r / 2)).extractChannel(0).raw().toBuffer();
  const alpha = new Uint8Array(soft.buffer, soft.byteOffset, n);
  // Safety: the first frame must carry the whole edit. A concentrated difference left over
  // (e.g. a competitor name that was not replaced) rejects the animation.
  const firstOut = Buffer.from(first);
  applyPatch(firstOut, patch, alpha);
  const left = new Uint8Array(n);
  for (let p = 0; p < n; p++) left[p] = delta(firstOut, patch, p) > 40 ? 1 : 0;
  const leftover = density(left, width, height, w, 0.2);
  let rest = 0;
  for (const v of leftover) rest += v;
  if (rest > n * 0.0002) throw Error(`Ficou parte da edição por aplicar na animação (${rest} píxeis).`);
  const out: Buffer[] = [];
  for (const f of frames) {
    const pixels = Buffer.from(f);
    applyPatch(pixels, patch, alpha);
    out.push(await sharp(pixels, { raw: { width, height, channels: 4 } }).webp({ lossless: true }).toBuffer());
  }
  const output = meta.format === "gif"
    ? await sharp(out, { join: { animated: true } }).gif({ delay, loop, keepDuplicateFrames: true }).toBuffer()
    : await muxWebp(out, width, height, delay, loop);
  const final = await sharp(output, { animated: true }).metadata();
  if (final.width !== width || final.pageHeight !== height || final.pages !== count || JSON.stringify(final.delay) !== JSON.stringify(delay))
    throw Error("A montagem não preservou frames, dimensões ou tempos.");
  await writeFile(target, stripImageMetadata(output), { flag: "wx" });
  return { regions, area: area / n, moving };
}

/** Pixels whose (2w+1)² window has more than `share` of set pixels. */
function density(mask: Uint8Array, width: number, height: number, w: number, share: number) {
  const sum = new Int32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0, row = 0; x < width; x++) {
      row += mask[y * width + x];
      sum[(y + 1) * (width + 1) + x + 1] = sum[y * (width + 1) + x + 1] + row;
    }
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - w), y0 = Math.max(0, y - w), x1 = Math.min(width, x + w + 1), y1 = Math.min(height, y + w + 1);
      const c = sum[y1 * (width + 1) + x1] - sum[y0 * (width + 1) + x1] - sum[y1 * (width + 1) + x0] + sum[y0 * (width + 1) + x0];
      out[y * width + x] = c > share * (x1 - x0) * (y1 - y0) ? 1 : 0;
    }
  return out;
}

function applyPatch(pixels: Buffer, patch: Buffer, mask: Uint8Array) {
  for (let p = 0; p < mask.length; p++)
    if (mask[p])
      for (let channel = 0; channel < 4; channel++) {
        const index = p * 4 + channel;
        pixels[index] = Math.round(
          pixels[index] * (1 - mask[p] / 255) + (patch[index] * mask[p]) / 255,
        );
      }
}

function chunk(type: string, bytes: Buffer) {
  const header = Buffer.alloc(8);
  header.write(type);
  header.writeUInt32LE(bytes.length, 4);
  return Buffer.concat([
    header,
    bytes,
    ...(bytes.length % 2 ? [Buffer.alloc(1)] : []),
  ]);
}
// Explicit ANMF mux keeps duplicate WebP frames and exact per-frame delays.
async function muxWebp(
  frames: Buffer[],
  width: number,
  height: number,
  delay: number[],
  loop: number,
) {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x12;
  vp8x.writeUIntLE(width - 1, 4, 3);
  vp8x.writeUIntLE(height - 1, 7, 3);
  const anim = Buffer.alloc(6);
  anim.writeUInt16LE(loop, 4);
  const chunks = [chunk("VP8X", vp8x), chunk("ANIM", anim)];
  for (let i = 0; i < frames.length; i++) {
    const encoded = await sharp(frames[i]).webp({ lossless: true }).toBuffer();
    const imageChunks: Buffer[] = [];
    for (let offset = 12; offset + 8 <= encoded.length;) {
      const size = encoded.readUInt32LE(offset + 4),
        end = offset + 8 + size + (size % 2);
      if (
        ["VP8L", "VP8 ", "ALPH"].includes(
          encoded.toString("ascii", offset, offset + 4),
        )
      )
        imageChunks.push(encoded.subarray(offset, end));
      offset = end;
    }
    const header = Buffer.alloc(16);
    header.writeUIntLE(width - 1, 6, 3);
    header.writeUIntLE(height - 1, 9, 3);
    header.writeUIntLE(delay[i], 12, 3);
    header[15] = 2;
    chunks.push(chunk("ANMF", Buffer.concat([header, ...imageChunks])));
  }
  const body = Buffer.concat([Buffer.from("WEBP"), ...chunks]);
  const riff = Buffer.alloc(8);
  riff.write("RIFF");
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}
