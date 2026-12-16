// Brand & Media turned some competitor GIFs into still images (the edit could not be reused
// pixel for pixel). This rebuilds each one as a GIF with the edited areas in every frame, by
// code only (no image generation), and points the media and the approved site's asset to it.
// The approved HTML does not change; a GIF that fails any check keeps the still image.
// Usage: npx tsx scripts/animate-branded-stills.mts <productId>
import { readFile, copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { atomicWrite } from "../backend/services/atomicWrite.js";
import { animateStill } from "../backend/services/brandBatch.js";
import { getMediaJob, jobPaths } from "../backend/services/mediaJobs.js";

const [id] = process.argv.slice(2);
if (!/^[a-f0-9]{24}$/.test(id ?? "")) throw Error("Indica o productId.");
const media = await getMediaJob(id, jobPaths);
if (!media?.projectPath) throw Error("Produto sem pasta de projeto.");
const brandFile = path.join(jobPaths.root, "data/branding", id + ".json");
const translationFile = path.join(jobPaths.root, "data/translations", id + ".json");
const brand = JSON.parse(await readFile(brandFile, "utf8"));
const translation = JSON.parse(await readFile(translationFile, "utf8").catch(() => "null"));
const backup = path.join(jobPaths.root, "tmp/state-backups", new Date().toISOString().replace(/[:.]/g, "-"));
let changed = 0;
for (const asset of brand.selection ?? []) {
  if (!asset.animated || asset.status !== "completed" || !/-still\.webp$/.test(asset.output ?? "")) continue;
  const still = asset.output as string;
  console.log(`${asset.path}: a reconstruir a animação a partir de ${still}…`);
  const output = await animateStill(media.projectPath, asset, brand.revision, still);
  if (!output) {
    console.log("  a zona editada move-se na animação; fica a imagem estática.");
    continue;
  }
  if (!changed++) {
    await mkdir(backup, { recursive: true });
    await copyFile(brandFile, path.join(backup, "branding.json"));
    if (translation) await copyFile(translationFile, path.join(backup, "translation.json"));
  }
  asset.output = output;
  for (const [key, file] of Object.entries(translation?.assets ?? {}))
    if (file === still) translation.assets[key] = output;
  console.log(`  ${output}`);
}
if (changed) {
  await atomicWrite(brandFile, JSON.stringify(brand, null, 2) + "\n");
  if (translation) await atomicWrite(translationFile, JSON.stringify(translation, null, 2) + "\n");
  console.log(`${changed} animação(ões) reconstruída(s); cópia do estado anterior em ${backup}.`);
} else console.log("Nada a alterar.");
