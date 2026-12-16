// Section 4 sanity check before approving a site: composes the pages locally
// (no AI, nothing written to the workflow state) and reports what the sales
// page and advertorial actually keep from the competitor.
// Usage: npx tsx scripts/check-composition.mts <productId> [outDir]
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { parseHTML } from "linkedom";
import { buildTranslationContext } from "../backend/services/translationContext.js";
import { jobPaths } from "../backend/services/mediaJobs.js";

const id = process.argv[2];
if (!id) throw Error("Uso: npx tsx scripts/check-composition.mts <productId> [pasta]");
const out = process.argv[3];
const ctx: any = await buildTranslationContext(id, jobPaths);
let alerts = 0;
for (const p of ctx.pages) {
  if (!["advertorial", "content"].includes(p.page)) continue;
  const c = p.capture, v = c.visualContext?.desktop;
  const d = parseHTML(c.html).document;
  const hiddenBig = [...d.querySelectorAll("[data-hidden-template-sample]")].filter(
    (e) => (e.textContent || "").replace(/\s+/g, "").length > 400,
  ).length;
  const remaining = v?.remainingSource?.textLength ?? null;
  const problems = [
    c.blocks.length < 20 && `só ${c.blocks.length} blocos de texto`,
    remaining === 0 && "nenhum conteúdo do concorrente abaixo do hero/artigo",
    hiddenBig && `${hiddenBig} bloco(s) grande(s) do template escondido(s)`,
    p.page === "content" && v && !v.heroFacts?.usps?.length && "hero sem USPs do concorrente",
    p.page === "content" && v && !v.heroFacts?.cta && "hero sem botão do concorrente",
  ].filter(Boolean);
  alerts += problems.length;
  console.log(`${p.page}: ${c.blocks.length} blocos · corpo do concorrente ${remaining ?? "?"} caracteres` +
    (p.page === "content" ? ` · hero ${JSON.stringify(v?.heroFacts ?? {})}` : ""));
  for (const problem of problems) console.log("  ⚠ " + problem);
  if (out) {
    await mkdir(out, { recursive: true });
    await writeFile(path.join(out, p.page + ".html"), c.html);
  }
}
process.exitCode = alerts ? 1 : 0;
