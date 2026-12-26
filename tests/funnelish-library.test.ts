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

test("section 5 sends both sales page variants but never a page edited by hand", async () => {
  const { skipReason } = await import("../backend/services/funnelishSave.js");
  const shopify = { name: "Sales Page · SHOPIFY CHECKOUT", lastRevision: "B" };
  assert.equal(skipReason(shopify, undefined), null);
  // Skipped by the old Stripe-only rule: sent now, unless the user built it by hand meanwhile.
  assert.equal(skipReason(shopify, { revision: null, baseRevision: "B", skipped: "variante Shopify" }), null);
  assert.match(String(skipReason(shopify, { revision: null, baseRevision: "A", skipped: "variante Shopify" })), /editada à mão/);
  assert.match(String(skipReason(shopify, { revision: "A" })), /editada à mão/);
  assert.equal(skipReason({ name: "Sales Page · STRIPE CHECKOUT", lastRevision: "A" }, { revision: "A" }), null);
  assert.match(String(skipReason({ name: "Sales Page · STRIPE CHECKOUT", lastRevision: "B" }, { revision: "A" })), /editada à mão/);
  assert.equal(skipReason({ name: "Advertorial · Advertorial", lastRevision: "X" }, undefined), null);
});

// ---- Towella, 2026-12-25: what the user corrected by hand on the sales page ----
const target0 = () => ({ editor: { content: { id: "root", children: [] } }, page: { style: { desktop: {} } }, mode: "funnel_page", editor_version: "2.0", struct_version: "responsive" }) as any as NativeConfig;
const cdn = (s: string) => "https://images.funnelish.com/x/" + s;
const scope = "source-content-desktop";
function ownComparison(): LayoutNode {
  // As section 4 composes it: one SVG icon per row, so nothing in the boxes says ✓ or ✗.
  const rows = () => container(...FEATURES.map((f) => box(container(box(), box(text("paragraph", `<p>${f}</p>`))))));
  return L("section", { scope, children: [text("headline", "<h2>Towella mot et vanlig håndkle</h2>"), container(box(rows()), box(rows(), img("master.webp", 270, 270)))],
    comparison: { title: "Towella mot et vanlig håndkle", subtitle: "Sammenlign selv.", otherName: "Vanlig håndkle", productName: "Towella™", productImage: "master.webp", features: FEATURES } });
}
function towellaReviews(): LayoutNode {
  const s = reviewsSection();
  s.scope = scope;
  const walk = (n: LayoutNode) => {
    if (n.img?.src === "stars.webp") Object.assign(n.img, { width: 131, height: 20 });
    if (n.text?.startsWith("Klant")) Object.assign(n, text("headline", `<h2><strong>${n.text}</strong><span> · Oslo</span></h2>`));
    else if (n.text?.startsWith(LONG)) Object.assign(n, text("paragraph", `<p><span>«${LONG}»</span><span style="display:block"><span>★★★★★</span>&nbsp;<strong>Verifisert kunde</strong><span> · 5. desember 2026</span></span></p>`));
    n.children.forEach(walk);
  };
  walk(s);
  return s;
}
const nodesOf = (config: NativeConfig) => { const all: any[] = []; walkConfig(config.editor.content, (n) => all.push(n)); return all; };
const styleOf = (n: any) => n.parent_states.default.states.default.style.desktop;

test("our own comparison table reaches Funnelish as the component, with its icons and background", async () => {
  const { lostComponents } = await import("../backend/services/funnelishConvert.js");
  const page = L("root", { children: [ownComparison()] });
  const { config, report } = convertPage(target0(), page, { asset: cdn, library, productName: "Towella", brandColour: "#3B3025" });
  const html = nodesOf(config).filter((n) => n.type === "custom").map((n) => styleOf(n).html).join("");
  assert.equal(html.match(/class="vc-icon vc-cross"/g)?.length, FEATURES.length);
  assert.equal(html.match(/class="vc-icon vc-check"/g)?.length, FEATURES.length);
  assert.match(html, /Vanlig håndkle/);
  assert.equal(styleOf(config.editor.content.children[0]).backgroundColor, "#3B3025");
  assert.deepEqual(lostComponents(page, report.library), []);
  assert.deepEqual(lostComponents(page, []), ["comparison-table"], "a table taken apart is reported");
});

test("comments follow the user's cards: star strip is not a photo, no city, no quotes, proof line apart", () => {
  const data = detectReviews(towellaReviews())!;
  assert.ok(data, "a 131px star strip must not reject the card");
  assert.equal(data.cards[0].verified, "★★★★★ Verifisert kunde · 5. desember 2026");
  const { config } = convertPage(target0(), L("root", { children: [towellaReviews()] }), { asset: cdn, library, productName: "Towella" });
  const texts = nodesOf(config).filter((n) => /headline|paragraph/.test(n.type)).map((n) => n.content);
  assert.ok(texts.includes("<h2>Klant 1</h2>"), "the city goes");
  assert.ok(!texts.some((t) => /[«»]/.test(t)));
  assert.equal(texts.filter((t) => /Verifisert kunde/.test(t)).length, 3);
  // Without a proof line in the source, none is shown.
  const plain = convertPage(target0(), L("root", { children: [{ ...reviewsSection(), scope }] }), { asset: cdn, library });
  assert.ok(!nodesOf(plain.config).some((n) => /★★★★★<\/h2>/.test(n.content ?? "")));
});

test("the Shopify variant sells under the comments: bundles from the parameters and every buy button scrolls to them", () => {
  const risk = L("section", { scope, eid: "70", children: [L("row", { scope, widths: [100], children: [L("column", { scope, children: [text("headline", "<h2>Helt uten risiko</h2>"), L("button", { scope, html: "Kjøp", text: "Kjøp", href: "#next-step" })] })] })] });
  const page = () => L("root", { children: [ownComparison(), risk, towellaReviews(), L("section", { scope, children: [text("paragraph", "<p>support@louvidian.com</p>")] })] });
  const storeOffers = { bundles: [{ quantity: 2, price: 2249, compareAtPrice: 4498 }, { quantity: 1, price: 1299, compareAtPrice: 2598 }], locale: "nb-NO", currency: "NOK", brand: "Towella", unit: { name: "sett", pieces: 8 }, images: { 1: "pack-1.webp", 2: "pack-2.webp" }, links: { 1: "https://shop.example/cart/11:1" } };
  const { config } = convertPage(target0(), page(), { asset: cdn, library, productName: "Towella", brandColour: "#3B3025", page: "content", storeOffers });
  const nodes = nodesOf(config), holder = nodes.find((n) => n.parent_states?.default?.states?.default?.data?.cssId === "bundles");
  assert.ok(holder);
  const row = nodes.find((n) => n.id === holder.parent), column = row.children[0].children;
  assert.match(JSON.stringify(column[0]), /Helt uten risiko/, "same row as the block above the comments");
  assert.equal(column.at(-1), holder, "right after the comments");
  assert.match(JSON.stringify(column.at(-2)), /Klant 1/);
  const code = styleOf(holder.children[0].children[0]).html, cfg = JSON.parse(code.match(/const CONFIG = (\{[\s\S]*?\n\});/)![1]);
  assert.deepEqual(cfg.offers.map((o: any) => [o.quantity, o.price, o.checkoutUrl]), [[1, 1299, "https://shop.example/cart/11:1"], [2, 2249, ""]]);
  assert.equal(cfg.offers[0].image, cdn("pack-1.webp"));
  assert.deepEqual([cfg.labels.set, cfg.labels.buyNow, cfg.rating, cfg.freeShipping], ["sett", "Kjøp nå", 4.8, false], "the page says 4,8/5 and does not promise free shipping");
  const clicks = nodes.flatMap((n) => n.parent_states?.default?.states?.default?.interaction?.onClick ?? []);
  assert.ok(clicks.length && clicks.every((c: any) => c.action === "goto-element" && c.element === "#bundles"));
  // Images without a reserved height load at once, or the scroll stops short of the bundles.
  assert.ok(nodes.filter((n) => n.type === "image" && !styleOf(n).size?.height).every((n) => styleOf(n).lazyload?.booleanValue === false));
  // The Stripe variant keeps its next step and has no bundles.
  const stripe = nodesOf(convertPage(target0(), page(), { asset: cdn, library, page: "content" }).config);
  assert.ok(stripe.some((n) => n.parent_states?.default?.states?.default?.interaction?.onClick?.[0]?.action === "next-step"));
});

test("the payments of the parameters decide which sales page variants are sent", async () => {
  const { unusedVariant } = await import("../backend/services/funnelishSave.js");
  const all = [{ page: "content", name: "Sales Page · STRIPE CHECKOUT" }, { page: "content", name: "Sales Page · SHOPIFY CHECKOUT" }, { page: "checkout", name: "Checkout · Checkout" }];
  const sent = (p: any, refs = all) => refs.filter((r) => !unusedVariant(r, p, refs)).map((r) => r.name.split(" · ")[1].split(" ")[0]);
  assert.deepEqual(sent("shopify"), ["SHOPIFY", "Checkout"]);
  assert.deepEqual(sent("stripe"), ["STRIPE", "Checkout"]);
  assert.deepEqual(sent("both"), ["STRIPE", "SHOPIFY", "Checkout"]);
  assert.deepEqual(sent(undefined), ["STRIPE", "SHOPIFY", "Checkout"]);
  assert.deepEqual(sent("shopify", [all[0], all[2]]), ["STRIPE", "Checkout"], "a funnel with one variant keeps it");
});

test("template widgets take the approved words and texts only use fonts the pages load", async () => {
  const { replaceTexts } = await import("../backend/services/funnelishConvert.js");
  const own = '<style>.a{color:red}</style><!-- PAGO --><div><svg><path d="M1"/></svg><span>\n  Veilig betalen\n</span><span>90 dagen garantie</span></div>';
  assert.equal(replaceTexts(own, "<div><span>Sikker betaling</span><span>90 dagers garanti</span></div>"), own.replace("Veilig betalen", "Sikker betaling").replace("90 dagen garantie", "90 dagers garanti"));
  assert.equal(replaceTexts(own, "<p>Bare én</p>"), null);
  const faq = L("faq", { scope, title: "Hva?", html: "<p>Svar</p>", style: style({ fontFamily: "open-sans" }) });
  const { config } = convertPage(target0(), L("root", { children: [L("section", { scope, children: [faq] })] }), { asset: cdn, library });
  assert.equal(styleOf(nodesOf(config).find((n) => n.type === "faq")).font.fontFamily, "Poppins");
});

test("columns that fit in one row need no block of CSS", () => {
  const cols = (widths: number[]) => L("container", { scope, widths, mobileWidths: widths.map(() => 100), children: widths.map((_, i) => box(text("paragraph", `<p>Kolonne ${i}</p>`))),
    style: { desktop: { display: "flex", direction: "row", flexWrap: "wrap" } as any, mobile: { display: "flex", direction: "column", flexWrap: "wrap" } as any } });
  const codes = (widths: number[]) => nodesOf(convertPage(target0(), L("root", { children: [cols(widths)] }), { asset: cdn }).config).filter((n) => n.type === "custom").length;
  assert.equal(codes([15, 70, 15]), 0);
  assert.equal(codes([50, 50, 50, 50]), 1, "two rows still need it");
});

test("card photos fill the card in Funnelish, and the score glued to its label is read", async () => {
  const { buildStoreBundles } = await import("../backend/services/funnelishLibrary.js");
  const { config } = convertPage(target0(), L("root", { children: [towellaReviews()] }), { asset: cdn, library, productName: "Towella" });
  // No size at all: a height alone shrinks the photo, both make Funnelish's image server stretch it.
  const photos = nodesOf(config).filter((n) => n.type === "image").map(styleOf).filter((s) => /photo\d/.test(s.image));
  assert.equal(photos.length, 3);
  for (const s of photos) assert.deepEqual([s.size.width, s.size.height, s.maxWidth], [null, null, undefined]);
  const offers = { bundles: [{ quantity: 1, price: 1299, compareAtPrice: 2598 }], locale: "nb-NO", currency: "NOK", brand: "Towella", images: {} };
  const rating = (pageText: string) => JSON.parse(buildStoreBundles(library.bundles!, offers, { brandColour: "#3B3025", image: (s) => s, pageText }).match(/const CONFIG = (\{[\s\S]*?\n\});/)![1]).rating;
  assert.deepEqual([rating("Utmerket4,7  2 000+ Anmeldelser"), rating("14,7 / 5"), rating("Pris 4,5 kg")], [4.7, 0, 0]);
});
