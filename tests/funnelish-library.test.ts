import { test } from "node:test";
import assert from "node:assert/strict";
import { buildComparison, buildReviews, detectComparison, detectReviews, loadLibrary } from "../backend/services/funnelishLibrary.js";
import { convertPage, walkConfig, type NativeConfig } from "../backend/services/funnelishConvert.js";
import type { LayoutNode, LayoutStyle } from "../backend/services/funnelishLayout.js";

const library = loadLibrary(process.cwd());
const box4 = { top: 0, right: 0, bottom: 0, left: 0 };
const style = (s: Partial<LayoutStyle> = {}) => ({
  desktop: { fontSize: 18, color: "#303030", padding: box4, margin: box4, width: 800, slotWidth: 800, ...s } as LayoutStyle,
  mobile: { fontSize: 16, color: "#303030", padding: box4, margin: box4, width: 370, slotWidth: 370, ...s } as LayoutStyle,
});
const L = (kind: LayoutNode["kind"], extra: Partial<LayoutNode> = {}): LayoutNode => ({ kind, style: style(), children: [], ...extra });
const text = (kind: "headline" | "paragraph", html: string) => L(kind, { html, text: html.replace(/<[^>]+>/g, "") });
const img = (src: string, width: number, height: number) => L("image", { img: { src, alt: "", width, height } as any });
const box = (...children: LayoutNode[]) => L("box", { children });
const container = (...children: LayoutNode[]) => L("container", { children });

const LONG = "Ik had al jaren last van rode, geïrriteerde huidplooien en dit is het eerste product dat echt helpt.";
function reviewsSection(cards = 3): LayoutNode {
  const card = (i: number) => box(container(
    box(img(`photo${i}.webp`, 300, 300)),
    box(container(box(img(`flag.webp`, 24, 24)), box(text("paragraph", `<p><strong>Klant ${i}</strong></p>`)), box(img("stars.webp", 100, 20)))),
    // A template sample inside the card stays hidden and is ignored.
    box(L("image", { sample: true, img: { src: "sample.webp", width: 0, height: 0 } as any })),
    box(text("paragraph", `<p>${LONG} (${i})</p>`)),
  ));
  return L("section", { children: [
    text("headline", "<h2>Je bent niet de enige</h2>"),
    text("paragraph", "<p><strong>Beoordeeld met 4,8/5</strong></p>"),
    container(...Array.from({ length: cards }, (_, i) => card(i + 1))),
  ] });
}

const FEATURES = ["Verlicht jeuk", "Houdt huidplooien droog", "Beschermt tegen wrijving", "Niet-vette formule"];
function comparisonSection(extra: LayoutNode[] = []): LayoutNode {
  const row = (f: string) => container(box(text("paragraph", `<p>${f}</p>`)), box(img("cross.webp", 119, 24)), box(img("check.webp", 119, 24)));
  return L("section", { children: [
    text("headline", "<h2>Waarom kiezen voor Kalmera™?</h2>"),
    container(box(text("paragraph", "<p>Traditionele huidcrèmes</p>")), box(img("logo.webp", 55, 55))),
    ...FEATURES.map(row),
    img("product.webp", 480, 480),
    ...extra,
  ] });
}

test("the library holds the reference structures for reviews and the comparison table", () => {
  assert.ok(library.reviews?.component && library.reviews.slots.card);
  assert.match(library.comparison?.html ?? "", /veloma-comparison/);
});

test("a reviews block is read from the approved page (visible content only)", () => {
  const data = detectReviews(reviewsSection())!;
  assert.ok(data);
  assert.equal(data.title, "Je bent niet de enige");
  assert.equal(data.rating, "<strong>Beoordeeld met 4,8/5</strong>");
  assert.equal(data.cards.length, 3);
  assert.deepEqual({ ...data.cards[0], text: "" }, { photo: "photo1.webp", flag: "flag.webp", name: "Klant 1", stars: "stars.webp", text: "" });
  assert.match(data.cards[2].text, /\(3\)$/);
});

test("the reviews reference structure takes only approved content, one box per card", () => {
  const data = detectReviews(reviewsSection(4))!;
  let id = 1000;
  const root = buildReviews(library.reviews!, data, (s) => "https://images.funnelish.com/x/" + s, () => ++id, 77);
  assert.equal(root.parent, 77);
  const contents: string[] = [];
  const images: string[] = [];
  const ids = new Set<number>();
  const walk = (n: any) => {
    if (n.id !== undefined && n.type) {
      assert.ok(!ids.has(n.id), "unique ids");
      ids.add(n.id);
      if (n.content && /headline|paragraph/.test(n.type)) contents.push(n.content);
      const d = n.parent_states.default.states.default.style.desktop;
      if (n.type === "image" && d.visible !== false) images.push(d.image);
    }
    for (const c of n.children ?? []) if (c && typeof c === "object") walk(c);
  };
  walk(root);
  const all = contents.join("\n");
  // Nothing from the reference product remains in the texts or images.
  assert.doesNotMatch(all, /Veloma|Peter van Dijk|Daan de Jong|liesschimmel/);
  assert.ok(images.every((u) => u.startsWith("https://images.funnelish.com/x/")), images.join(","));
  for (let i = 1; i <= 4; i++) assert.match(all, new RegExp(`Klant ${i}`));
  assert.match(all, /Je bent niet de enige/);
  const grid = root.children[0].children[1];
  assert.equal(grid.children.length, 4);
  assert.equal(grid.parent_states.default.states.default.style.desktop.children.length, 4);
  // Every card comes from the same model, so the first is not taller than the rest (Lungs Pills).
  const shape = (b: any) => JSON.stringify(b, (k, v) => (/^(id|parent|content|image)$/.test(k) ? undefined : v));
  assert.ok(grid.children.every((b: any) => shape(b) === shape(grid.children[0])));
});

test("stars read with the reviews title are not repeated in it (the template keeps its star line)", () => {
  const section = reviewsSection();
  section.children[0] = text("headline", "<p>★★★★★</p><h3>Wat anderen zeggen</h3>");
  assert.equal(detectReviews(section)!.title, "Wat anderen zeggen");
});

test("a comparison table is read and filled into the reference HTML with the brand colour", () => {
  const data = detectComparison(comparisonSection())!;
  assert.ok(data);
  assert.equal(data.title, "Waarom kiezen voor Kalmera™?");
  assert.equal(data.otherName, "Traditionele huidcrèmes");
  assert.equal(data.productImage, "product.webp");
  assert.deepEqual(data.features, FEATURES);
  const html = buildComparison(library.comparison!, data, { productName: "Kalmera", brandColour: "#173551", image: (s) => "https://images.funnelish.com/x/" + s });
  assert.match(html, /Waarom kiezen voor <span>Kalmera™\?<\/span>/);
  assert.match(html, /repeat\(4, minmax\(112px, 1fr\)\)/);
  assert.doesNotMatch(html, /veloma|Veloma|repeat\(5,/);
  assert.match(html, /--section-bg: #173551;/);
  assert.equal(html.match(/class="vc-feature-text"/g)?.length, 8);
  assert.match(html, /src="https:\/\/images\.funnelish\.com\/x\/product\.webp"/);
});

test("blocks that are more than a plain table or review list keep the generic conversion", () => {
  assert.equal(detectComparison(comparisonSection([L("button", { text: "Koop nu", html: "Koop nu" })])), null);
  const reviews = reviewsSection();
  reviews.children.push(L("button", { text: "Bestel", html: "Bestel" }));
  assert.equal(detectReviews(reviews), null);
});

test("convertPage puts the reference structures in the page", () => {
  const target: NativeConfig = { editor: { content: { id: "root", children: [] } }, page: { style: { desktop: {} } }, mode: "funnel_page", editor_version: "2.0", struct_version: "responsive" } as any;
  const scope = "source-salespage-desktop";
  const page = L("root", { children: [{ ...reviewsSection(), scope }, { ...comparisonSection(), scope }] });
  const { config, report } = convertPage(target, page, { asset: (s) => "https://images.funnelish.com/x/" + s, library, productName: "Kalmera" });
  assert.deepEqual(report.library.sort(), ["comparison-table: 4 linhas", "reviews: 3 cartões"]);
  let custom = "";
  walkConfig(config.editor.content, (n: any) => {
    const d = n.parent_states?.default?.states?.default?.style?.desktop;
    if (n.type === "custom" && /product-comparison/.test(d?.html ?? "")) custom = d.html;
  });
  assert.match(custom, /Traditionele huidcrèmes/);
});

test("the sticky CTA bar takes a light tint of the theme colour, not the template's orange", async () => {
  const { tintStickyBars } = await import("../backend/services/funnelishConvert.js");
  const sticky = { id: 1, type: "section", parent_states: { default: { states: { default: { style: { desktop: { sticky: { enabled: true }, backgroundColor: "#F5A623" } } } } } }, children: [] };
  const plain = { id: 2, type: "section", parent_states: { default: { states: { default: { style: { desktop: { backgroundColor: "#F5A623" } } } } } }, children: [] };
  tintStickyBars({ id: "root", children: [sticky, plain] }, "#075BA8");
  assert.equal(sticky.parent_states.default.states.default.style.desktop.backgroundColor, "#DAE6F2");
  assert.equal(plain.parent_states.default.states.default.style.desktop.backgroundColor, "#F5A623");
});

test("section 5 never sends a Shopify variant nor a page edited by hand after our save", async () => {
  const { skipReason } = await import("../backend/services/funnelishSave.js");
  assert.match(String(skipReason({ name: "Sales Page · SHOPIFY CHECKOUT", lastRevision: "B" }, undefined)), /Shopify/);
  assert.equal(skipReason({ name: "Sales Page · STRIPE CHECKOUT", lastRevision: "A" }, { revision: "A" }), null);
  assert.match(String(skipReason({ name: "Sales Page · STRIPE CHECKOUT", lastRevision: "B" }, { revision: "A" })), /editada à mão/);
  assert.equal(skipReason({ name: "Advertorial · Advertorial", lastRevision: "X" }, undefined), null);
});
