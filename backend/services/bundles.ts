import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export function bundleTargets(quantities: number[], revision: number) {
  if (!quantities.length || quantities.some((n) => !Number.isInteger(n) || n < 1 || n > 12) ||
      !Number.isInteger(revision) || revision < 1)
    throw Error("Indica as quantidades das ofertas (1 a 12 unidades) e uma revisão válida.");
  return [...new Set(quantities)].map((quantity) => ({
    quantity,
    source: `.media-work/branding-r${revision}/bundle-${quantity}.png`,
    path: `brand/pack-${quantity}-lifestyle-r${revision}.webp`,
  }));
}

async function validateScene(bytes: Buffer, quantity: number) {
  const meta = await sharp(bytes).metadata();
  if ((meta.pages ?? 1) !== 1 || (meta.width ?? 0) < 512 || meta.width !== meta.height ||
      (meta.hasAlpha && (await sharp(bytes).stats()).channels.at(-1)!.min !== 255))
    throw Error(`O bundle de ${quantity} unidade(s) tem de ser uma fotografia quadrada, opaca e com pelo menos 512x512.`);
}

/** Import AI-created photographic scenes; never assemble transparent cutouts. */
export async function createBundles(project: string, master: string, quantities: number[], revision: number) {
  const targets = bundleTargets(quantities, revision);
  const bytes = await readFile(path.join(project, master));
  const metadata = await sharp(bytes).metadata();
  if ((metadata.width ?? 0) < 512 || (metadata.height ?? 0) < 512 || metadata.hasAlpha !== true)
    throw Error("O product master tem de ter pelo menos 512x512 e fundo transparente antes de criar bundles.");
  const alpha = (await sharp(bytes).ensureAlpha().stats()).channels[3];
  if (alpha.min > 12 || alpha.max < 243)
    throw Error("O product master não contém transparência válida para criar bundles.");
  const outputs: { quantity: number; path: string }[] = [];
  for (const target of targets) {
    const file = path.join(project, target.path);
    try {
      const existing = await readFile(file);
      await validateScene(existing, target.quantity);
      if ((await sharp(existing).metadata()).format !== "webp")
        throw Error("Bundle existente inválido: formato WebP obrigatório.");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      let generated: Buffer;
      try { generated = await readFile(path.join(project, target.source)); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        throw Error(`A IA não criou o bundle com fundo de ${target.quantity} unidade(s). O original foi preservado.`);
      }
      await validateScene(generated, target.quantity);
      await writeFile(file, await sharp(generated).webp({ quality: 90, effort: 5 }).toBuffer(), { flag: "wx" });
    }
    outputs.push({ quantity: target.quantity, path: target.path });
  }
  return outputs;
}
