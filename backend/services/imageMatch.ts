import sharp from "sharp";

/**
 * "Is this edit really an edit of that picture?", by code. An edit keeps its source's
 * scene (only a brand or a caption changes), so both have nearly the same thumbnail.
 * On Teeth Paste (2026-12-21) the batch wrote 14 of 16 results into another image's file:
 * names and dimensions were right, the pictures were not, and nothing noticed.
 */
const SIDE = 32;
export type Signature = Float64Array;

export async function imageSignature(input: string | Buffer): Promise<Signature> {
  const raw = await sharp(input, { page: 0, pages: 1 })
    .flatten({ background: "#808080" }).toColourspace("srgb").resize(SIDE, SIDE, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const out = new Float64Array(SIDE * SIDE * 3);
  let mean = 0;
  for (let i = 0; i < out.length; i++) mean += raw[i] / out.length;
  let norm = 0;
  for (let i = 0; i < out.length; i++) { out[i] = raw[i] - mean; norm += out[i] ** 2; }
  norm = norm > SIDE * SIDE ? Math.sqrt(norm) : Infinity; // a plain colour keeps zeros
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}
/** A plain-colour picture has no scene to compare. */
export const isFlat = (s: Signature) => s.every((v) => Math.abs(v) < 1e-9);
/** 1 = same picture, 0 = unrelated. */
export function similarity(a: Signature, b: Signature) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}
/** Two sources this close are the same picture (e.g. a GIF and its recompressed copy). */
export const SAME_PICTURE = 0.985;
/** Below this a result shows nothing of the source, however close the others are. */
export const MIN_SCENE = 0.6;

/** Index of the first equal picture, for every picture (itself when it is the first). */
export function twins(signatures: Signature[]) {
  return signatures.map((s, i) => {
    for (let j = 0; j < i; j++) if (similarity(s, signatures[j]) >= SAME_PICTURE) return j;
    return i;
  });
}

/**
 * For every source, the generated file that shows it: its own when that is right, else the
 * swapped one (rescued without asking the AI again), or null. A result belongs to the source
 * it resembles most: similar infographics reach 0.84 between them, so a fixed threshold alone
 * would accept the wrong one.
 */
export function assignResults(sources: Signature[], results: (Signature | null)[]) {
  const same = twins(sources);
  const owner = results.map((r) => {
    if (!r) return -1;
    let best = -1, top = MIN_SCENE;
    sources.forEach((s, i) => { const v = similarity(s, r); if (v > top) { top = v; best = i; } });
    return best < 0 ? -1 : same[best];
  });
  return sources.map((source, own) => {
    if (owner[own] === same[own]) return { index: own, score: similarity(source, results[own]!) };
    let best: { index: number; score: number } | null = null;
    owner.forEach((o, i) => {
      if (o !== same[own]) return;
      const score = similarity(source, results[i]!);
      if (!best || score > best.score) best = { index: i, score };
    });
    return best as { index: number; score: number } | null;
  });
}
