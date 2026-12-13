/*
 * Historical name retained for compatibility.
 *
 * This script deliberately does not composite a product over a source image.
 * That old approach was the bug: it left the competitor product/brand visible
 * underneath the new master. Product replacement is now performed as an
 * isolated media-edit operation, and this script only validates the resulting
 * generator outputs without mutating them.
 */
import { stat } from "node:fs/promises";

const root = "projects/erecton-inhaler-nl-nl";
const outputs = [
  `${root}/content/generator/content-1842bd7440afaa80-branded-r1.webp`,
  `${root}/content/generator/content-41feb342663bfa85-branded-r1.webp`,
  `${root}/content/generator/content-7de6ed5a355e3c31-branded-r1.webp`,
  `${root}/content/generator/content-d00ed27eef6c7e41-branded-r1.webp`,
  `${root}/content/generator/content-f9e390f5c4ffee1c-branded-r1.webp`,
  `${root}/content/generator/content-1d31b0c811cc86f1-branded-r1.gif`,
  `${root}/advertorial/generator/advertorial-43442087d0a201af-branded-r1.webp`,
  `${root}/advertorial/generator/advertorial-8848c32ea77c8443-branded-r1.webp`,
  `${root}/advertorial/generator/advertorial-9f2bf73d8da2f549-branded-r1.webp`,
];

const missing = [];
for (const file of outputs) {
  try {
    const info = await stat(file);
    if (!info.size) missing.push(`${file} (empty)`);
    else console.log(`${file} (${info.size} bytes)`);
  } catch {
    missing.push(file);
  }
}
if (missing.length) {
  console.error("Missing or empty generator outputs:");
  for (const file of missing) console.error(`- ${file}`);
  process.exitCode = 1;
} else {
  console.log("Asset outputs exist. No destructive overlay repair was performed.");
}
