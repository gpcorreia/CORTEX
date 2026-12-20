// Remove metadata (EXIF, XMP, IPTC, comments, C2PA content credentials) from
// images without re-encoding: pixels stay identical. For images that enter
// the project from outside the workflow (manual edits, ChatGPT, ezgif...).
// Usage: npx tsx scripts/strip-image-metadata.mts <file-or-folder> [...]
import { stat } from "node:fs/promises";
import { stripMetadataFile, stripMetadataInTree } from "../backend/tools/imageMetadata.js";
const targets = process.argv.slice(2);
if (!targets.length) throw Error("Indica ficheiros ou pastas.");
let total = 0;
for (const target of targets) {
  const changed = (await stat(target)).isDirectory()
    ? await stripMetadataInTree(target)
    : (await stripMetadataFile(target)) ? [target] : [];
  for (const file of changed) console.log("limpo:", file);
  total += changed.length;
}
console.log(total, "ficheiro(s) sem metadata.");
