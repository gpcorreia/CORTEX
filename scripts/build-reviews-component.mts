// Builds the Section 4 "reviews" adaptation component from the user's own
// comments container (Veloma, element 575649 — funnelish-library/components/
// reviews), so competitor comments are shown in OUR comment cards.
//   1. Saves the element's HTML as funnelish-library/components/reviews/component.html
//      (only when a saved Veloma page is given; the file is kept in the library).
//   2. Writes components/adaptation/reviews/{desktop,mobile}.html + catalogue entry.
// Fields: f1 title, f2 rating line, then per card k (0-based): f{3+2k} name,
// f{4+2k} text; images i{2k} photo, i{2k+1} flag (market flag). Cards come in
// rows of three (the row is cloned, so every card keeps the element's styles);
// unused cards are hidden at composition time.
// Usage: npx tsx scripts/build-reviews-component.mts [tmp/funnelish/save/veloma-5753629.html]
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { parseHTML } from "linkedom";

const root = process.cwd();
const ROWS = 3;
const library = path.join(root, "funnelish-library/components/reviews/component.html");
const saved = process.argv[2];
if (saved) {
  const page = parseHTML(await readFile(saved, "utf8")).document;
  const element = [...page.querySelectorAll("div")].find((e) =>
    String(e.className).split(/\s+/).includes("el-575649"),
  );
  if (!element) throw Error("Elemento 575649 (comentários) não encontrado em " + saved);
  await writeFile(library, element.outerHTML + "\n");
}
const { document } = parseHTML(`<html><body>${await readFile(library, "utf8")}</body></html>`);
const component = document.querySelector(".el-575649")!;
component.setAttribute("data-library-component", "reviews");
const blank = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
// Header: stars stay; title and rating line become fields.
const [title, ...samples] = [...component.querySelectorAll(".el-704046 h3")];
// The second sample line ("Ontdek de indrukwekkende resultaten…") has no competitor counterpart.
samples.forEach((e) => e.remove());
title.innerHTML = `<strong data-component-field="f1">Je bent niet de enige.</strong>`;
const rating = component.querySelector(".el-307256 h2")!;
rating.innerHTML = `<strong data-component-field="f2">4,8/5</strong>`;
// Cards: the three boxes of the first row, then cloned rows.
const rowWrapper = component.querySelector(".el-615211")!.closest(".element-wrapper")!;
for (const a of [...rowWrapper.querySelectorAll("a")]) a.replaceWith(...a.childNodes);
rowWrapper.querySelectorAll("source").forEach((e) => e.remove());
for (let r = 1; r < ROWS; r++) {
  const clone = rowWrapper.cloneNode(true) as Element;
  clone.querySelectorAll("style").forEach((e) => e.remove()); // same rules as the first row
  rowWrapper.parentElement!.append(clone);
}
const rows = [...component.querySelectorAll(".el-615211")];
let card = 0;
for (const row of rows)
  for (const box of [...row.children]) {
    const images = [...box.querySelectorAll("img")];
    const [photo, flag, stars] = images; // photo, flag, Trustpilot stars
    for (const [image, key] of [[photo, 2 * card], [flag, 2 * card + 1]] as const) {
      image.setAttribute("data-component-image", "i" + key);
      image.setAttribute("src", blank);
      image.removeAttribute("srcset");
      image.setAttribute("alt", "");
    }
    flag.setAttribute("data-component-flag", "");
    stars.setAttribute("alt", "★★★★★");
    box.querySelector("h2")!.innerHTML = `<span data-component-field="f${3 + 2 * card}">Naam</span>`;
    const text = box.querySelector(".paragraph-inner")!;
    text.innerHTML = `<p data-component-field="f${4 + 2 * card}">Tekst</p>`;
    card++;
  }
// Funnelish lazy-loads with a script we do not ship: real src only, no CORS mode.
for (const image of [...component.querySelectorAll("img")]) {
  for (const a of ["data-src", "data-srcset", "crossorigin", "loading"]) image.removeAttribute(a);
  const src = image.getAttribute("src") || "";
  if (src.startsWith("//")) image.setAttribute("src", "https:" + src);
}
// A last row with fewer cards keeps one-third cards, centred (desktop only).
const partial = document.createElement("style");
partial.textContent = "@media only screen and (min-width: 1024px) { .el-575649 .el-615211.container[data-partial-row] { justify-content: center !important; } .el-575649 .el-615211.container[data-partial-row] > .container-box { flex: 0 1 calc(100% / 3) !important; max-width: calc(100% / 3) !important; } }";
component.prepend(partial);
const html = component.outerHTML.replace(/<!--[\s\S]*?-->/g, "");
const dir = path.join(root, "funnelish-library/auditoria-templates-louvidian/Templates/sales-page/components/adaptation/reviews");
await mkdir(dir, { recursive: true });
for (const view of ["desktop", "mobile"]) await writeFile(path.join(dir, `${view}.html`), html + "\n");
const catalogueFile = path.join(root, "funnelish-library/auditoria-templates-louvidian/Templates/visual-adaptation-components.json");
const catalogue = JSON.parse(await readFile(catalogueFile, "utf8"));
catalogue.content.reviews = {
  files: {
    desktop: "components/adaptation/reviews/desktop.html",
    mobile: "components/adaptation/reviews/mobile.html",
  },
  cards: card,
};
await writeFile(catalogueFile, JSON.stringify(catalogue, null, 2) + "\n");
console.log("reviews:", html.length, "bytes,", card, "cards");
