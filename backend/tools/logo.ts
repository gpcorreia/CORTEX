import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

async function alphaBounds(svg: string): Promise<{ bounds: Bounds; width: number; height: number }> {
  const { data, info } = await sharp(Buffer.from(svg))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let left = info.width,
    top = info.height,
    right = -1,
    bottom = -1;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++)
      if (data[(y * info.width + x) * 4 + 3] > 8) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
  if (right < 0) throw Error("O logo SVG está vazio.");
  return { bounds: { left, top, right, bottom }, width: info.width, height: info.height };
}

/** Enforces a visually attached trademark and removes unused SVG canvas. */
export async function normalizeTrademarkLogo(file: string) {
  const original = await readFile(file, "utf8");
  const viewBox = original.match(
    /\bviewBox\s*=\s*["']\s*(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+([\d.]+)\s*["']/i,
  );
  const trademark = original.match(
    /<text\b([^>]*)>\s*(?:™|&#8482;|&#x2122;)\s*<\/text>/i,
  );
  // A wordmark fully converted to outlines (™ included) does not depend on the
  // viewer's installed fonts. Accept it when the ™ is declared accessibly and
  // only tighten its canvas; the ™ position is then part of the drawn artwork.
  const outlinedTrademark = !trademark && /<path\b/i.test(original) &&
    /(?:aria-label\s*=\s*["'][^"']*™|<title>[^<]*™)/i.test(original);
  if (viewBox && outlinedTrademark) {
    const box = await alphaBounds(original), [minX, minY, w, h] = viewBox.slice(1).map(Number);
    const sx = w / box.width, sy = h / box.height, pad = Math.max(1, h * 0.025);
    await writeFile(file, original.replace(viewBox[0], `viewBox="${(minX + box.bounds.left * sx - pad).toFixed(2)} ${(minY + box.bounds.top * sy - pad).toFixed(2)} ${((box.bounds.right - box.bounds.left + 1) * sx + pad * 2).toFixed(2)} ${((box.bounds.bottom - box.bounds.top + 1) * sy + pad * 2).toFixed(2)}"`));
    return;
  }
  if (!viewBox || !trademark)
    throw Error("O logo tem de conter viewBox e o símbolo ™ como texto SVG (ou em contornos, declarado no aria-label/title).");
  const minX = Number(viewBox[1]),
    minY = Number(viewBox[2]),
    boxWidth = Number(viewBox[3]),
    boxHeight = Number(viewBox[4]);
  const withoutTrademark = original.replace(trademark[0], "");
  const base = await alphaBounds(withoutTrademark);
  const baseRight = minX + ((base.bounds.right + 1) / base.width) * boxWidth;
  const fontSize = Number(
    trademark[1].match(/\bfont-size\s*=\s*["']([\d.]+)/i)?.[1] ?? 12,
  );
  // SVG fonts have left-side bearing before the visible T. A slight geometric
  // overlap keeps the visible trademark optically attached to the last glyph.
  const x = baseRight - Math.max(0.5, fontSize * 0.06);
  const attributes = /\bx\s*=\s*["'][^"']*["']/i.test(trademark[1])
    ? trademark[1].replace(
        /\bx\s*=\s*["'][^"']*["']/i,
        `x="${x.toFixed(2)}"`,
      )
    : `${trademark[1]} x="${x.toFixed(2)}"`;
  let normalized = original.replace(trademark[0], `<text${attributes}>™</text>`);
  const complete = await alphaBounds(normalized);
  const scaleX = boxWidth / complete.width,
    scaleY = boxHeight / complete.height,
    padding = Math.max(1, boxHeight * 0.025);
  normalized = normalized.replace(
    viewBox[0],
    `viewBox="${(minX + complete.bounds.left * scaleX - padding).toFixed(2)} ${(minY + complete.bounds.top * scaleY - padding).toFixed(2)} ${((complete.bounds.right - complete.bounds.left + 1) * scaleX + padding * 2).toFixed(2)} ${((complete.bounds.bottom - complete.bounds.top + 1) * scaleY + padding * 2).toFixed(2)}"`,
  );
  await writeFile(file, normalized);
}
