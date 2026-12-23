import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Inputs } from "./inputs.js";

type ReferenceAsset = { role: string; original: string; animated?: boolean; product?: boolean };

/** Reuses a downloaded product photograph; never generates or substitutes a product. */
export async function prepareProductReference(
  project: string,
  revision: number,
  inputs: Inputs,
  assets: ReferenceAsset[],
  selection: { source: string; animated?: boolean; product?: boolean }[] = [],
) {
  let bytes: Buffer | undefined;
  if (inputs.productImage) {
    bytes = Buffer.from(inputs.productImage.split(",")[1], "base64");
  } else {
    if (!inputs.sameProduct) throw Error("Falta a fotografia do produto.");
    const approved = selection.filter((asset) => asset.product !== false)
      .map(({ source, animated, product }) => ({ role: "selected", original: source, animated, product }));
    // Generator also contains text-only images for translation. Prefer evidence that
    // the product is visible before comparing the backdrops of possible references.
    const ranked: (ReferenceAsset & { score: number })[] = [];
    for (const asset of approved) {
      if (asset.animated) continue;
      const full = path.resolve(project, asset.original);
      if (!full.startsWith(path.resolve(project) + path.sep)) continue;
      try { ranked.push({ ...asset, score: await plainBackdropScore(await readFile(full)) }); }
      catch { /* unreadable or animated: ignored, the ordered fallback below still applies */ }
    }
    ranked.sort((a, b) => b.score - a.score);
    const downloaded = assets.filter((asset) => asset.product !== false);
    const candidates = [
      ...ranked.filter((asset) => asset.product === true),
      ...downloaded.filter((asset) => asset.product === true),
      ...ranked,
      ...downloaded.filter((asset) => asset.role === "product"),
      ...approved.filter((asset) => asset.original.startsWith("content/")),
      ...downloaded.filter((asset) => asset.original.startsWith("content/")),
      ...approved,
      ...downloaded,
    ];
    const seen = new Set<string>();
    for (const candidate of candidates) {
      if (candidate.animated || seen.has(candidate.original)) continue;
      seen.add(candidate.original);
      const full = path.resolve(project, candidate.original);
      if (!full.startsWith(path.resolve(project) + path.sep)) throw Error("Referência fora do projeto.");
      let content: Buffer;
      try { content = await readFile(full); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; throw error; }
      try {
        const info = await sharp(content).metadata();
        if ((info.pages ?? 1) !== 1) continue;
      } catch { continue; }
      bytes = content;
      break;
    }
    if (!bytes) throw Error("Não existem imagens estáticas disponíveis nos downloads ou na seleção. Coloca uma das imagens descarregadas do produto em content/generator e tenta novamente.");
  }
  const metadata = await sharp(bytes).metadata();
  if ((metadata.pages ?? 1) !== 1) throw Error("A referência do produto deve ser uma imagem estática.");
  const reference = `brand/reference-r${revision}.webp`;
  await writeFile(path.join(project, reference), await sharp(bytes).webp({ lossless: true }).toBuffer(), { flag: "wx" });
  return reference;
}

/** Share of border pixels close to the border's median colour (0–1), weighted by size. */
export async function plainBackdropScore(bytes: Buffer) {
  const info = await sharp(bytes).metadata();
  if ((info.pages ?? 1) !== 1 || !info.width || !info.height) return -1;
  const size = 64;
  const { data } = await sharp(bytes).flatten({ background: "#ffffff" }).resize(size, size, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const border: number[][] = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
    if (x < 3 || y < 3 || x >= size - 3 || y >= size - 3) { const i = (y * size + x) * 3; border.push([data[i], data[i + 1], data[i + 2]]); }
  const median = [0, 1, 2].map((c) => border.map((p) => p[c]).sort((a, b) => a - b)[border.length >> 1]);
  const plain = border.filter((p) => p.every((v, c) => Math.abs(v - median[c]) < 18)).length / border.length;
  return plain * Math.min(1, Math.min(info.width, info.height) / 400);
}

export function productEditPolicy(inputs: Inputs) {
  return inputs.sameProduct
    ? "Same product: preserve geometry, packaging, placement and unmarked surfaces; edit only existing brands and necessary translations. An unbranded product without text to localize MUST be keep. Identify the product from the selected references; reuse its unchanged source as master when suitable, without generation or forced transparency."
    : "Use the uploaded product photo and approved master for replacement; preserve product specifications.";
}
