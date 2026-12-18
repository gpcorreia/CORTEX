// Builds the Section 4 "comparison-table" adaptation component from the
// user's comparison HTML (funnelish-library/components/comparison-table/
// component.html), so the planner can put a competitor's comparison table
// into our design. Fields: f1 title, f2 subtitle, f3 alternative's name,
// f4–f11 feature rows (in order). The alternative's column mirrors the rows
// (crosses) at composition time; product name, photo and theme colours are
// filled by code (visualComposition.finishComparison).
// Usage: npx tsx scripts/build-comparison-component.mts
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { parseHTML } from "linkedom";

const root = process.cwd();
const ROWS = 8;
const source = await readFile(path.join(root, "funnelish-library/components/comparison-table/component.html"), "utf8");
const { document } = parseHTML(`<html><body><div class="product-comparison-block" data-comparison-block="">${source.replace(/veloma-comparison/g, "product-comparison")}</div></body></html>`);
const q = (s: string) => document.querySelector(s)!;
q(".vc-title").innerHTML = `<span data-component-field="f1">Waarom kiezen voor Product™?</span>`;
q(".vc-subtitle").setAttribute("data-component-field", "f2");
q(".vc-other .vc-product-name").setAttribute("data-component-field", "f3");
q(".vc-other .vc-product-image").remove();
q(".vc-product .vc-product-name").textContent = "Product™";
const photo = q(".vc-product .vc-product-image");
photo.setAttribute("data-comparison-product", "");
photo.setAttribute("src", "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E");
photo.setAttribute("alt", "Product™");
for (const side of ["vc-other", "vc-product"]) {
  const list = q(`.${side} .vc-features`);
  const model = list.querySelector(".vc-feature")!;
  const rows = Array.from({ length: ROWS }, (_, i) => {
    const row = model.cloneNode(true) as Element;
    const text = row.querySelector(".vc-feature-text")!;
    text.textContent = `Kenmerk ${i + 1}`;
    if (side === "vc-product") text.setAttribute("data-component-field", `f${i + 4}`);
    else text.setAttribute("data-comparison-mirror", `f${i + 4}`);
    return row;
  });
  list.replaceChildren(...rows);
}
const html = document.querySelector(".product-comparison-block")!.outerHTML
  .replace(/<!--[\s\S]*?-->/g, "")
  // Poppins is served locally by the composition; no third-party font request.
  .replace(/@import url\([^)]*\);?/g, "")
  .replace(/repeat\(5,/g, `repeat(${ROWS},`);
const dir = path.join(root, "funnelish-library/auditoria-templates-louvidian/Templates/sales-page/components/adaptation/comparison-table");
await mkdir(dir, { recursive: true });
for (const view of ["desktop", "mobile"]) await writeFile(path.join(dir, `${view}.html`), html + "\n");
const catalogueFile = path.join(root, "funnelish-library/auditoria-templates-louvidian/Templates/visual-adaptation-components.json");
const catalogue = JSON.parse(await readFile(catalogueFile, "utf8"));
catalogue.content["comparison-table"] = {
  files: {
    desktop: "components/adaptation/comparison-table/desktop.html",
    mobile: "components/adaptation/comparison-table/mobile.html",
  },
  viewportWide: true,
};
await writeFile(catalogueFile, JSON.stringify(catalogue, null, 2) + "\n");
console.log("comparison-table:", html.length, "bytes,", ROWS, "rows");
