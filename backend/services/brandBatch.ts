import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { adaptAnimation, transferEditToAnimation, fitAnimationBudget, MAX_ANIMATION_PIXELS } from "./animation.js";
import { importGeneratedImage } from "../tools/images.js";
import type { SelectedAsset } from "./branding.js";

export interface BatchImage {
  path: string;
  source: string;
  outputTarget: string;
  width: number;
  height: number;
}
export interface BatchEdit { path: string; output: string | null; status: "completed" | "keep" | "pending" }

// Animations expose only their first composited frame to the single agent request.
// adaptAnimation reuses that edit only when every changed pixel is invariant in
// the complete source animation; otherwise it keeps the animation pending.
export async function prepareBatchImages(project: string, selection: SelectedAsset[], cache: string) {
  const images: BatchImage[] = [];
  const frames = new Map<string, BatchImage[]>();
  await mkdir(cache, { recursive: true });
  const agentWork = path.join(project, ".media-work", path.basename(cache));
  await mkdir(agentWork, { recursive: true });
  for (const asset of selection) {
    const source = path.resolve(project, asset.source);
    // Animations above the budget are processed at the size adaptAnimation will use.
    const bytes = asset.animated ? await fitAnimationBudget(await readFile(source)) : await readFile(source);
    const meta = await sharp(bytes, { animated: true }).metadata();
    const outputTarget = path.join(
      agentWork,
      "generated",
      `${createHash("sha256").update(asset.path).digest("hex").slice(0, 24)}.webp`,
    );
    await mkdir(path.dirname(outputTarget), { recursive: true });
    if (!asset.animated) {
      images.push({
        path: asset.path,
        source,
        outputTarget,
        width: meta.width!,
        height: meta.height!,
      });
      continue;
    }
    const count = meta.pages ?? 1, width = meta.width!, height = meta.pageHeight ?? meta.height!;
    if (width * height * count > MAX_ANIMATION_PIXELS)
      throw Error(`Animação demasiado grande: ${asset.path} (${width}×${height}×${count} frames).`);
    const raw = await sharp(bytes, { page: 0, pages: 1 }).ensureAlpha().raw().toBuffer();
    const hash = createHash("sha256").update(raw).digest("hex");
    const file = path.join(agentWork, "frames", `${hash}.webp`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, await sharp(raw, { raw: { width, height, channels: 4 } }).webp({ lossless: true }).toBuffer());
    const entry = {
      path: `${asset.path}#0`,
      source: file,
      outputTarget,
      width,
      height,
    };
    images.push(entry);
    frames.set(asset.path, Array.from({ length: count }, () => entry));
  }
  return { images, frames };
}

/**
 * Animated competitor media whose edit came out as a still: rebuilds the animation with the
 * edited areas in every frame (code only, no new image generation). Returns the new output,
 * or null when the edited areas move in the animation (the still is kept).
 */
export async function animateStill(project: string, asset: SelectedAsset, revision: number, still: string) {
  if (!asset.animated || !asset.source) return null;
  const output = asset.path.slice(0, -path.extname(asset.path).length) + `-branded-r${revision}.${asset.format}`;
  try {
    await transferEditToAnimation(path.resolve(project, asset.source), path.resolve(project, still), path.resolve(project, output));
    return output;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return output;
    return null;
  }
}

export async function importBatchAsset(
  project: string, asset: SelectedAsset, revision: number, cache: string,
  prepared: Awaited<ReturnType<typeof prepareBatchImages>>, edits: BatchEdit[],
  importImage = importGeneratedImage,
) {
  const entries = prepared.frames.get(asset.path) ?? prepared.images.filter((image) => image.path === asset.path);
  const result = (entry: BatchImage) => {
    const matches = edits.filter((edit) => edit.path === entry.path);
    if (matches.length !== 1 || !["keep", "completed"].includes(matches[0].status))
      throw Error("Imagem pendente ou resultado em falta: " + entry.path);
    return matches[0];
  };
  if (entries.every((entry) => result(entry).status === "keep")) {
    asset.action = "keep";
    asset.output = asset.path;
    asset.status = "completed";
    return;
  }
  const output = asset.path.slice(0, -path.extname(asset.path).length) + `-branded-r${revision}.${asset.animated ? asset.format : "webp"}`;
  const target = path.resolve(project, output);
  const importEntry = async (entry: BatchImage, destination: string) => {
    const edit = result(entry);
    if (edit.status === "keep") await writeFile(destination, await readFile(entry.source));
    else {
      if (typeof edit.output !== "string" || !edit.output) throw Error("Ficheiro gerado em falta.");
      const generated = path.resolve(project, edit.output);
      const assigned = path.resolve(entry.outputTarget);
      if (generated !== assigned)
        throw Error("A IA devolveu um ficheiro diferente do outputTarget autorizado.");
      await importImage(generated, destination, entry.source, [path.dirname(assigned)]);
    }
  };
  if (asset.animated) {
    try {
      await adaptAnimation(path.resolve(project, asset.source), target,
        path.join(cache, createHash("sha256").update(asset.path).digest("hex")),
        async (_source, destination, index) => {
          if (index > 0)
            throw Error("A alteração não pertence a uma região estática da animação.");
          await importEntry(entries[0], destination);
          return true;
        }, undefined, false, true);
    } catch (error) {
      if (!/região estática/.test((error as Error).message)) throw error;
      // The edit is not pixel-exact outside the product (the image edit redraws the whole
      // frame). Edited first frame as a still; then try to bring its edited areas into
      // every frame when they stay still in the animation, so the GIF stays a GIF.
      const still = asset.path.slice(0, -path.extname(asset.path).length) + `-branded-r${revision}-still.webp`;
      await importEntry(entries[0], path.resolve(project, still));
      const animated = await animateStill(project, asset, revision, still);
      if (animated) {
        asset.action = "both";
        asset.output = animated;
        asset.status = "completed";
        return "";
      }
      // The competitor brand moves with the animation, so the single edited frame
      // cannot be reused. Leaving the animation pending blocks the workflow and
      // keeping it would publish the competitor brand: use the edited first frame
      // as a still image with the same dimensions, and report it for review.
      asset.action = "both";
      asset.output = still;
      asset.status = "completed";
      return `${asset.path}: a marca do concorrente move-se na animação; usado o primeiro frame editado como imagem estática (${still}). Revê se a animação é necessária.`;
    }
  } else await importEntry(entries[0], target);
  asset.action = "both";
  asset.output = output;
  asset.status = "completed";
  return "";
}
