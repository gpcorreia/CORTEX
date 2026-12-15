import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { buildTranslationContext } from "../backend/services/translationContext.js";
import {
  renderComposedPage,
  loadTemplates,
} from "../backend/services/templateComposition.js";
import { composeVisualPages } from "../backend/services/visualComposition.js";
import { createHash } from "node:crypto";
const root = path.resolve("tmp/section4-visual-integration"),
  id = "729484ce29df89484389ca4e";
const paths = {
  root: process.cwd(),
  inputsDir: path.join(root, "state/inputs"),
  stateDir: path.join(root, "state/workflows"),
  projectsDir: path.join(root, "projects"),
};
const ctx = await buildTranslationContext(id, paths, [1]);
console.log("Visual composition", ctx.visualComposition);
const assets: Record<string, string> = JSON.parse(await readFile(path.join(root,'preview-assets.json'),'utf8')).assets,
  issues: any[] = [];
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const rules = await readFile("agents/references/translation-prompt.md", "utf8"),
  template = await readFile(
    "agents/prompts/03-translation-execution.md",
    "utf8",
  );
const prefix = sha(
  JSON.stringify({
    locale: ctx.inputs.locale,
    currency: ctx.inputs.currency,
    brand: ctx.brand?.brandName ?? "",
    rules,
    template,
  }),
);
const cache = JSON.parse(
  await readFile(`tmp/product-media-jobs/${id}/translation/cache.json`, "utf8"),
);
const templates = await loadTemplates(process.cwd());
const hashes: Record<string, Record<string, string>> = {};
for (const stage of (process.argv[2]?.split(',') || [
  "template",
  "source",
  "branding",
  "translation",
  "final",
] as const) as ("template"|"source"|"branding"|"translation"|"final")[]) {
  const pages =
    stage === "translation" || stage === "final"
      ? ctx.pages
      : await composeVisualPages(
          ctx.captured,
          [1],
          templates,
          ctx.compositionProduct,
          id,
          ctx.project,
          { stage },
        );
  const output = path.join(root, "previews", stage);
  await mkdir(output, { recursive: true });
  hashes[stage] = {};
  for (const page of pages) {
    Object.assign(assets, page.capture.localAssets || {});
    const translations: Record<string, string> = {};
    const old = page.fixed
      ? { blocks: [] }
      : JSON.parse(
          await readFile(
            path.join(
              ctx.project,
              "funil/traducao/competitor-1",
              page.page + ".json",
            ),
            "utf8",
          ),
        );
    const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
    const bySource = new Map(
      old.blocks.map((b: any) => [normalize(b.source), b.translation]),
    );
    for (const b of page.capture.blocks) {
      const found =
        cache[sha(prefix + b.kind + (b.role ?? "body") + b.source)] ??
        cache[sha(prefix + b.kind + "body" + b.source)] ??
        bySource.get(normalize(b.source));
      translations[b.id] = ["template", "source", "branding"].includes(stage)
        ? b.source
        : typeof found === "string"
          ? found
          : b.source;
      if (!found && stage === "final")
        issues.push({ page: page.page, id: b.id, source: b.source });
    }
    const media: Record<string, string> = {};
    for (const m of page.capture.media) {
      if (m.url.startsWith("project:")) {
        const relative = m.url.slice(8);
        const { assetKey } =
          await import("../backend/services/funnelPreview.js");
        const k = assetKey(relative);
        assets[k] = relative;
        media[m.id] = `/api/workflows/${id}/translation/assets/${k}`;
      }
    }
    const html = page.fixed
      ? page.capture.html
      : renderComposedPage(
          page.capture,
          translations,
          ctx.inputs.locale,
          media,
        );
    await writeFile(path.join(output, page.page + ".html"), html);
    hashes[stage][page.page] = sha(html);
    console.log(stage, page.page, {
      blocks: page.capture.blocks.length,
      assets: Object.keys(page.capture.localAssets || {}).length,
    });
    await writeFile(
      path.join(output, page.page + ".capture.json"),
      JSON.stringify(page.capture),
    );
  }
}
await writeFile(
  path.join(root, "stage-hashes.json"),
  JSON.stringify(hashes, null, 2),
);
await writeFile(
  path.join(root, "preview-assets.json"),
  JSON.stringify({ project: ctx.project, assets }, null, 2),
);
await writeFile(
  path.join(root, "compile-issues.json"),
  JSON.stringify(issues, null, 2),
);
console.log("Uncached blocks", issues.length);
