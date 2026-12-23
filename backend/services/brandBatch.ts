import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { adaptAnimation, transferEditToAnimation, fitAnimationBudget, MAX_ANIMATION_PIXELS } from "./animation.js";
import { importGeneratedImage } from "../tools/images.js";
import type { SelectedAsset } from "./branding.js";
import { assignResults, imageSignature, isFlat, similarity, twins, type Signature } from "./imageMatch.js";
import { translateAnimations } from "./animationText.js";
import type { TriageTask } from "./mediaTriage.js";
import type { TokenUsage } from "./codexTask.js";

export interface BatchImage {
  path: string;
  source: string;
  outputTarget: string;
  width: number;
  height: number;
  /** Set when an equal picture is already in the batch: its edit is used, nothing is paid twice. */
  sameAs?: string;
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
  for (const [index, asset] of selection.entries()) {
    const source = path.resolve(project, asset.source);
    // Animations above the budget are processed at the size adaptAnimation will use.
    const bytes = asset.animated ? await fitAnimationBudget(await readFile(source)) : await readFile(source);
    const meta = await sharp(bytes, { animated: true }).metadata();
    const outputTarget = path.join(
      agentWork,
      "generated",
      // Numbered and readable: with 17 bare hashes the AI wrote pictures into each other's file.
      `${String(index + 1).padStart(2, "0")}-${path.parse(asset.path).name.replace(/[^a-z0-9-]+/gi, "-").slice(0, 60)}.webp`,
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
  const signatures = await Promise.all(images.map((image) => imageSignature(image.source)));
  const first = twins(signatures);
  const shared = new Map<string, BatchImage>();
  for (const [i, image] of images.entries()) {
    if (first[i] === i || isFlat(signatures[i])) continue;
    const original = images[first[i]];
    // Changed in place: the frames of an animation point to this same entry.
    image.sameAs = original.path;
    image.outputTarget = original.outputTarget;
    shared.set(image.path, image);
  }
  return { images: images.filter((image) => !image.sameAs), frames, shared };
}

/**
 * Checks that every generated file shows ITS source, by comparing pictures. A result saved in
 * another image's file goes back to its owner (no AI); what nobody drew becomes pending, so
 * a wrong picture never reaches a page.
 */
export async function verifyBatch(prepared: { images: BatchImage[] }, edits: BatchEdit[]) {
  const { images } = prepared;
  const sources = await Promise.all(images.map((image) => imageSignature(image.source)));
  const answers = images.map((image) => edits.filter((edit) => edit.path === image.path));
  const results = await Promise.all(images.map(async (image, i): Promise<Signature | null> => {
    const [edit] = answers[i];
    if (answers[i].length !== 1 || edit.status !== "completed" || !edit.output) return null;
    return imageSignature(await readFile(image.outputTarget)).catch(() => null);
  }));
  const assigned = assignResults(sources, results);
  const targets = images.map((image) => image.outputTarget);
  const rescued: string[] = [], missing: string[] = [];
  for (const [i, image] of images.entries()) {
    const [edit] = answers[i];
    if (!results[i]) continue; // kept, refused or absent: importBatchAsset reports it
    const match = assigned[i];
    if (match) {
      if (match.index !== i) {
        image.outputTarget = targets[match.index];
        edit.output = targets[match.index];
        rescued.push(image.path);
      }
      continue;
    }
    // Nobody's picture: a large product replacement can look like this, a swap cannot.
    const best = Math.max(...sources.map((s) => similarity(s, results[i]!)));
    const own = similarity(sources[i], results[i]!);
    if (isFlat(sources[i]) || (own >= 0.3 && own >= best - 1e-9)) continue;
    edit.status = "pending";
    edit.output = null;
    missing.push(image.path);
  }
  return { rescued, missing };
}

/** Translates the captions of the selected GIFs in every frame. Finished ones leave the batch. */
export async function translateSelectedAnimations(options: {
  project: string; selection: SelectedAsset[]; revision: number; cache: string;
  locale: string; brand: string; references: string; task: TriageTask;
}): Promise<{ notes: string[]; usage: TokenUsage | null }> {
  const { project, revision } = options;
  const gifs = options.selection.filter((a) => a.animated && a.format === "gif" && a.status !== "completed");
  if (!gifs.length) return { notes: [], usage: null };
  const ends = await Promise.all(gifs.map(async (a) => {
    const file = path.resolve(project, a.source), pages = (await sharp(file, { animated: true }).metadata()).pages ?? 1;
    const last = await sharp(file, { page: pages - 1, pages: 1 }).png().toBuffer();
    return [await imageSignature(file), await imageSignature(last)];
  }));
  const start = twins(ends.map((e) => e[0])), end = twins(ends.map((e) => e[1]));
  const timing = await Promise.all(gifs.map(a => sharp(path.resolve(project, a.source), {animated:true}).metadata()));
  const owner = gifs.map((_, i) => {
    const candidate = start[i];
    return start[i] === end[i] && timing[i].pages === timing[candidate].pages &&
      JSON.stringify(timing[i].delay) === JSON.stringify(timing[candidate].delay) ? candidate : i;
  });
  const target = (a: SelectedAsset) => a.path.slice(0, -path.extname(a.path).length) + `-branded-r${revision}.gif`;
  const unique = gifs.filter((_, i) => owner[i] === i);
  const report = await translateAnimations({
    files: unique.map((a) => ({ source: path.resolve(project, a.source), target: path.resolve(project, target(a)) })),
    workDir: path.join(options.cache, "animation-text"), locale: options.locale, brand: options.brand,
    schemas: {
      boxes: path.join(options.references, "animation-text-boxes.schema.json"),
      states: path.join(options.references, "animation-text-states.schema.json"),
    },
    task: options.task,
  });
  const notes: string[] = [];
  for (const [i, asset] of gifs.entries()) {
    const leader = gifs[owner[i]], key = path.resolve(project, leader.source);
    if (report.unchanged.has(key)) { asset.action = "keep"; asset.output = asset.path; asset.status = "completed"; continue; }
    if (!report.done.has(key)) {
      if (leader === asset) notes.push(`${asset.path}: legendas do GIF não traduzidas por código (${report.skipped.get(key) ?? "sem resultado"}).`);
      continue;
    }
    if (leader !== asset) await copyFile(path.resolve(project, target(leader)), path.resolve(project, target(asset)), constants.COPYFILE_EXCL);
    asset.action = "both"; asset.output = target(asset); asset.status = "completed";
  }
  return { notes, usage: report.usage };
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
  const entries = prepared.frames.get(asset.path) ?? [...prepared.images, ...prepared.shared.values()].filter((image) => image.path === asset.path);
  const result = (entry: BatchImage) => {
    const matches = edits.filter((edit) => edit.path === (entry.sameAs ?? entry.path));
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
  let output = asset.path.slice(0, -path.extname(asset.path).length) + `-branded-r${revision}.${asset.animated ? asset.format : "webp"}`;
  if (!asset.animated) {
    const base=output.slice(0,-5);
    for(let version=2;await access(path.resolve(project,output)).then(()=>true,()=>false);version++) output=`${base}-v${version}.webp`;
  }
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
      // Intermediate edits belong to this attempt's cache. Legacy stills in
      // generator are preserved and must never prevent an animated retry.
      const still = path.relative(project, path.join(cache, createHash("sha256").update(asset.path).digest("hex") + "-still.webp"));
      await importEntry(entries[0], path.resolve(project, still));
      const animated = await animateStill(project, asset, revision, still);
      if (animated) {
        asset.action = "both";
        asset.output = animated;
        asset.status = "completed";
        return "";
      }
      // Never downgrade an animated source to a still. A GIF/WebP animation must
      // remain animated even when the first-frame edit cannot be transferred to
      // every frame; leave it pending for a proper frame-by-frame edit/retry.
      throw Error(
        `${asset.path}: não foi possível editar todos os frames mantendo a animação. ` +
        "O GIF fica pendente; não será convertido numa imagem estática.",
      );
    }
  } else await importEntry(entries[0], target);
  asset.action = "both";
  asset.output = output;
  asset.status = "completed";
  return "";
}
