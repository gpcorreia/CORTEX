// Creates the sales-page hero again for one workflow (one AI call, no retries).
// Earlier hero files stay on disk. Usage: npx tsx scripts/redo-hero.mts <productId>
import { redoHero } from "../backend/services/branding.js";

const id = process.argv[2];
if (!id) throw Error("Uso: npx tsx scripts/redo-hero.mts <productId>");
const started = Date.now();
const hero = await redoHero(id);
console.log(`Hero criado em ${Math.round((Date.now() - started) / 1000)} s:`);
for (const asset of hero) console.log(" ", asset.path);
