// Section 5: reference structures (funnelish-library/components). When the approved page has
// a block of a known kind (reviews, comparison table), the conversion uses the reference
// structure, with its own desktop/tablet/mobile styles, and only swaps in the approved
// content. Copy is never invented: every text and image comes from the approved page.
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";
import type { LayoutNode } from "./funnelishLayout.js";

type Json = any;
export interface Library {
  reviews?: { component: Json; slots: Json };
  comparison?: { html: string };
  bundles?: { html: string };
}

export function loadLibrary(root: string): Library {
  const dir = path.join(root, "funnelish-library", "components");
  const lib: Library = {};
  try {
    const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
    for (const c of manifest.components ?? []) {
      const file = path.join(dir, c.file);
      if (c.id === "reviews") lib.reviews = { component: JSON.parse(readFileSync(file, "utf8")), slots: c.slots };
      if (c.id === "shopify-bundles") lib.bundles = { html: readFileSync(file, "utf8") };
      if (c.id === "comparison-table") lib.comparison = { html: readFileSync(file, "utf8") };
    }
  } catch {
    // No library: the generic conversion is used.
  }
  return lib;
}

// ---------------- reading the approved block ----------------

interface Leaf { node: LayoutNode; kind: string; text: string; html: string; w: number; h: number; src: string }
const visible = (n: LayoutNode) => !n.sample && !n.style.desktop.hidden;
function leaves(n: LayoutNode, out: Leaf[] = []): Leaf[] {
  if (!visible(n) && n.kind !== "root") return out;
  if (["headline", "paragraph", "image", "button", "buttonV2", "custom", "unknown", "faq", "imageSlider", "native"].includes(n.kind)) {
    // Visible text only (the composition hides template samples inside some blocks).
    const text = n.html ? inlineHtml(n.html).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim() : (n.text ?? "").trim();
    if (n.kind === "image" || text || n.kind === "native" || n.kind === "imageSlider")
      out.push({ node: n, kind: n.kind, text, html: n.html ?? "", w: n.img?.width ?? 0, h: n.img?.height ?? 0, src: n.img?.src ?? "" });
    return out;
  }
  n.children.forEach((c) => leaves(c, out));
  return out;
}
const isText = (l: Leaf) => l.kind === "headline" || l.kind === "paragraph";

/** Inline HTML of the approved text, without the composition's inline styles. */
export function inlineHtml(html: string) {
  const { document } = parseHTML(`<html><body><div id="x">${html}</div></body></html>`);
  const root = document.querySelector("#x")!;
  for (const e of [...root.querySelectorAll("[style]")]) {
    if (/display\s*:\s*none/i.test(e.getAttribute("style") ?? "")) e.remove();
    else e.removeAttribute("style");
  }
  for (const e of [...root.querySelectorAll("*")]) {
    if (!/^(STRONG|B|EM|I|U|S|BR|SPAN|A)$/.test(e.tagName)) e.replaceWith(...e.childNodes, ...(/^(P|H\d|DIV|LI)$/.test(e.tagName) ? [document.createTextNode(" ")] : []));
  }
  return root.innerHTML.replace(/\s+/g, " ").trim();
}

export interface ReviewsData {
  title: string;
  rating: string | null;
  cards: { photo: string; flag: string | null; name: string; stars: string | null; text: string; verified?: string }[];
}

/** "★★★★★ Verifisert kunde · 5. desember 2026": the proof line at the foot of a comment. */
const VERIFIED = /^[★⭐☆\s]{3,}\s*\p{L}.{0,80}$/u;
function splitVerified(html: string) {
  const { document } = parseHTML(`<html><body><div id="x">${html}</div></body></html>`);
  const root = document.querySelector("#x")!;
  // The last block of the comment, or the last line inside its only paragraph.
  const text = (e?: Element | null) => (e?.textContent || "").replace(/[\s\u00a0]+/g, " ").trim();
  const last = [...root.querySelectorAll("*")].find((e) => VERIFIED.test(text(e)) && text(root).endsWith(text(e)) && text(e) !== text(root));
  if (!last) return { text: html, verified: "" };
  const verified = text(last);
  last.remove();
  return { text: root.innerHTML, verified };
}

export function detectReviews(section: LayoutNode): ReviewsData | null {
  // A container whose boxes are cards (photo + short name + long text).
  const find = (n: LayoutNode): LayoutNode | null => {
    if (n.kind === "container") {
      const boxes = n.children.filter((b) => b.kind === "box" && visible(b));
      if (boxes.length >= 2 && boxes.every((b) => card(leaves(b)))) return n;
    }
    for (const c of n.children) {
      const r = find(c);
      if (r) return r;
    }
    return null;
  };
  const card = (ls: Leaf[]) => {
    // Wide low images are the star strip (131×20 on Towella), never a photo.
    const large = (l: Leaf) => l.w >= 120 && l.h >= 60;
    const photo = ls.filter((l) => l.kind === "image" && large(l)).sort((a, b) => b.w * b.h - a.w * a.h)[0];
    const texts = ls.filter(isText);
    const name = texts.find((t) => t.text.length <= 40);
    const proof = texts.find((t) => t !== name && VERIFIED.test(t.text));
    const body = texts.filter((t) => t !== name && t !== proof).sort((a, b) => b.text.length - a.text.length)[0];
    if (!photo || !name || !body || body.text.length < 60) return null;
    const rest = ls.filter((l) => l !== photo && l !== name && l !== body && l !== proof);
    // Only small images (flag, stars) may remain; any other text means it is not a plain review card.
    if (rest.some((l) => l.kind !== "image" || large(l))) return null;
    const after = (l: Leaf) => ls.indexOf(l) > ls.indexOf(name);
    const flag = rest.find((l) => !after(l) || l.w <= l.h * 1.6) ?? null;
    const stars = rest.find((l) => l !== flag && l.w > l.h * 1.6) ?? null;
    const split = splitVerified(body.html);
    const verified = split.verified || proof?.text;
    return { photo: photo.src, flag: flag?.src ?? null, name: name.text, stars: stars?.src ?? null, text: inlineHtml(split.text), ...(verified ? { verified } : {}) };
  };
  const grid = find(section);
  if (!grid) return null;
  const cards = grid.children.filter((b) => b.kind === "box" && visible(b)).map((b) => card(leaves(b))!);
  const all = leaves(section);
  const inGrid = new Set(leaves(grid).map((l) => l.node));
  const outside = all.filter((l) => !inGrid.has(l.node) && !(l.kind === "image" && l.w < 40));
  // Outside the cards: one title and an optional rating line, nothing else.
  if (outside.some((l) => !isText(l)) || outside.length < 1 || outside.length > 2) return null;
  // The template keeps its star line above the title, so stars read with the title are dropped.
  return { title: outside[0].text.replace(/^[\s★☆]+/, ""), rating: outside[1] ? inlineHtml(outside[1].html) : null, cards };
}

export interface ComparisonData {
  title: string;
  subtitle: string | null;
  otherName: string;
  otherImage: string | null;
  productImage: string | null;
  productLabel: string | null;
  features: string[];
}

export function detectComparison(section: LayoutNode): ComparisonData | null {
  // Our own component, read by its fields (funnelishLayout.ts). Its rows carry one SVG icon each,
  // so the shape below never matched it and it was rebuilt box by box (Towella, 2026-12-25).
  const own = section.comparison;
  if (own?.title && own.features.length)
    return { title: own.title, subtitle: own.subtitle, otherName: own.otherName, otherImage: null, productImage: own.productImage, productLabel: own.productName || null, features: own.features };
  const all = leaves(section);
  // Feature rows: containers whose content is exactly one text and two small icons.
  const rows: { node: LayoutNode; text: Leaf; icons: Leaf[] }[] = [];
  const walk = (n: LayoutNode) => {
    if (n.kind === "container" && visible(n)) {
      const ls = leaves(n);
      const texts = ls.filter(isText), icons = ls.filter((l) => l.kind === "image" && l.w <= 140 && l.h <= 60);
      if (texts.length === 1 && icons.length === 2 && ls.length === 3) {
        rows.push({ node: n, text: texts[0], icons });
        return;
      }
    }
    n.children.forEach(walk);
  };
  walk(section);
  if (rows.length < 3) return null;
  const used = new Set<LayoutNode>(rows.flatMap((r) => [r.text, ...r.icons].map((l) => l.node)));
  const rest = all.filter((l) => !used.has(l.node));
  const texts = rest.filter(isText);
  const heads = texts.filter((t) => t.node.kind === "headline" || t.text.length > 25);
  const title = heads[0];
  if (!title) return null;
  // Header of the table: the alternative's name (short text) and the product (image or text).
  const other = texts.find((t) => t !== title && t.text.length <= 40);
  const images = rest.filter((l) => l.kind === "image");
  const productImage = images.sort((a, b) => b.w * b.h - a.w * a.h)[0] ?? null;
  const subtitle = texts.find((t) => t !== title && t !== other) ?? null;
  // Anything else (buttons, other blocks) means the section is more than a comparison table.
  if (rest.some((l) => !isText(l) && l.kind !== "image")) return null;
  if (texts.some((t) => t !== title && t !== other && t !== subtitle)) return null;
  return {
    title: title.text,
    subtitle: subtitle?.text ?? null,
    otherName: other?.text ?? "",
    otherImage: null,
    productImage: productImage?.src ?? null,
    productLabel: productImage?.node.img?.alt || null,
    features: rows.map((r) => r.text.text),
  };
}

// ---------------- filling the reference structures ----------------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const st = (n: Json) => n.parent_states.default.states.default.style;
const at = (n: Json, p: number[]) => p.reduce((x, i) => x?.children?.[i], n);

/** Fresh ids for a cloned native subtree, with parents rewired. */
export function renumber(node: Json, newId: () => number, parent: number | string) {
  const walk = (n: Json, p: number | string) => {
    if (n.id !== undefined && n.type) {
      n.id = newId();
      if ("parent" in n || p) n.parent = p;
      p = n.id;
    }
    for (const c of n.children ?? []) if (c && typeof c === "object") walk(c, p);
  };
  walk(node, parent);
  return node;
}

/** The quotes around a whole comment go; quotes inside it stay. */
const unquoted = (html: string) => html.replace(/^((?:<[^>]+>|\s)*)[«„“"]/u, "$1").replace(/[»”“"]((?:<\/[^>]+>|\s)*)$/u, "$1");
function verifiedLine(text: string) {
  const [, stars, rest] = text.match(/^([★⭐☆]+)\s*(.*)$/u) ?? ["", "", text];
  const cut = rest.search(/\s+[·•|]\s+/), label = cut < 0 ? rest : rest.slice(0, cut), date = cut < 0 ? "" : rest.slice(cut).trim();
  const span = (colour: string, html: string) => `<span style="font-size: 11px; color: ${colour}; margin: 0px;">${html}</span>`;
  return `<h2>${stars ? span("rgb(245, 179, 1)", stars + "&nbsp;") : ""}${span("rgb(47, 125, 50)", `<strong>${esc(label)}</strong>`)}${date ? span("rgb(85, 85, 85)", " " + esc(date)) : ""}</h2>`;
}

export function buildReviews(lib: NonNullable<Library["reviews"]>, data: ReviewsData, image: (src: string) => string, newId: () => number, parent: number) {
  const root = JSON.parse(JSON.stringify(lib.component));
  const s = lib.slots;
  const title = at(root, s.title.path), rating = at(root, s.rating.path), grid = at(root, s.cards.path);
  const stars = (title.content.match(/^<p[^>]*>[\s\S]*?<\/p>/) ?? [""])[0];
  title.content = `${stars}<h3><strong>${esc(data.title)}</strong></h3>`;
  if (data.rating) rating.content = `<h2>${data.rating}</h2>`;
  else st(rating).desktop.visible = st(rating).mobile.visible = false;
  // One box per approved card, all from the last model card: the template's first box has its
  // own photo size and fit, which made the first card taller than the rest in the carousel.
  const model = grid.children.at(-1);
  grid.children = data.cards.map(() => JSON.parse(JSON.stringify(model)));
  st(grid).desktop.children = grid.children.map(({ children: _c, ...slot }: Json) => slot);
  data.cards.forEach((c, i) => {
    const card = grid.children[i].children[0];
    const set = (p: number[], fn: (n: Json) => void) => { const n = at(card, p); if (n) fn(n); };
    set(s.card.photo, (n) => (st(n).desktop.image = image(c.photo)));
    set(s.card.flag, (n) => (c.flag ? (st(n).desktop.image = image(c.flag)) : (st(n).desktop.visible = st(n).mobile.visible = false)));
    // As the user edited the cards (Towella, 2026-12-25): name without the city, text without quotes.
    set(s.card.name, (n) => (n.content = `<h2>${esc(c.name.split(/\s+[·•|]\s*/)[0].trim())}</h2>`));
    set(s.card.stars, (n) => { if (c.stars) st(n).desktop.image = image(c.stars); });
    set(s.card.text, (n) => (n.content = `<p>${unquoted(c.text)}</p>`));
    if (s.card.verified) {
      if (c.verified) set(s.card.verified, (n) => (n.content = verifiedLine(c.verified!)));
      else at(card, s.card.verified.slice(0, -1))?.children.splice(s.card.verified.at(-1), 1);
    }
  });
  return renumber(root, newId, parent);
}

/** Id of the card container of a built reviews block (its Funnelish class is .el-<id>). */
export function reviewsGridId(lib: NonNullable<Library["reviews"]>, built: Json) {
  return at(built, lib.slots.cards.path).id as number;
}

// Colours for the comparison table from the brand colour.
const rgb = (h: string) => { const x = h.replace("#", ""); const f = x.length === 3 ? x.split("").map((c) => c + c).join("") : x.slice(0, 6); return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)); };
const toHex = (c: number[]) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase();
const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
export function comparisonColours(brand: string) {
  const b = /^#[0-9a-f]{3,8}$/i.test(brand) ? brand : "#2D553C";
  return {
    "--section-bg": toHex(rgb(b)),
    "--other-bg": mix(b, "#FFFFFF", 0.12),
    "--product-bg": mix(b, "#FFFFFF", 0.72),
    "--heading-color": "#FFFFFF",
    "--heading-accent": mix(b, "#FFFFFF", 0.72),
    "--other-text": mix(b, "#FFFFFF", 0.88),
    "--product-text": mix(b, "#000000", 0.45),
    "--check-bg": mix(b, "#000000", 0.05),
    "--cross-bg": mix(b, "#FFFFFF", 0.65),
  };
}

export function buildComparison(lib: NonNullable<Library["comparison"]>, data: ComparisonData, opts: { productName: string; brandColour: string; image: (src: string) => string }) {
  const { document } = parseHTML(`<html><body>${lib.html}</body></html>`);
  const q = (s: string) => document.querySelector(s);
  const title = q(".vc-title")!;
  const name = opts.productName.trim();
  const at = name ? data.title.toLowerCase().indexOf(name.toLowerCase()) : -1;
  if (at >= 0) {
    title.innerHTML = `${esc(data.title.slice(0, at))}<span>${esc(data.title.slice(at))}</span>`;
  } else title.textContent = data.title;
  const sub = q(".vc-subtitle");
  if (data.subtitle) sub!.textContent = data.subtitle;
  else sub?.remove();
  q(".vc-other .vc-product-name")!.textContent = data.otherName;
  const otherImg = q(".vc-other .vc-product-image");
  if (data.otherImage) otherImg!.setAttribute("src", opts.image(data.otherImage));
  else otherImg?.remove();
  q(".vc-product .vc-product-name")!.textContent = name || data.productLabel || "";
  const productImg = q(".vc-product .vc-product-image");
  const url = data.productImage ? opts.image(data.productImage) : "";
  if (url) {
    productImg!.setAttribute("src", url);
    productImg!.setAttribute("alt", name || data.productLabel || "");
  } else productImg?.remove();
  for (const side of [".vc-other", ".vc-product"]) {
    const list = q(`${side} .vc-features`)!;
    const model = list.querySelector(".vc-feature")!;
    const items = data.features.map((text) => {
      const f = model.cloneNode(true) as Element;
      f.querySelector(".vc-feature-text")!.textContent = text;
      return f;
    });
    list.replaceChildren(...items);
  }
  // Number of rows, product-neutral class name and brand colours.
  return themeComparison(document.body.innerHTML.replace(/veloma-comparison/g, "product-comparison"), opts.brandColour, data.features.length);
}

/** Theme colours and row count of the comparison markup (Section 4 component and Section 5 block). */
export function themeComparison(html: string, brandColour: string, rows: number) {
  html = html.replace(/grid-template-rows:\s*repeat\(\d+,/g, `grid-template-rows: repeat(${rows},`);
  for (const [k, v] of Object.entries(comparisonColours(brandColour))) html = html.replace(new RegExp(`${k}:\\s*#[0-9A-Fa-f]{3,8};`), `${k}: ${v};`);
  const c = comparisonColours(brandColour);
  return html.replace(/#101D14/g, c["--product-text"]).replace(/#D5F3DF/g, "#FFFFFF").replace(/rgba\(45,85,60,0\.14\)/g, `${c["--section-bg"]}24`);
}

// ---------------- Shopify bundles (the user's block, Towella, 2026-12-25) ----------------

export interface StoreOffers {
  bundles: { quantity: number; price: number; compareAtPrice: number }[];
  locale: string;
  currency: string;
  /** Brand, used as the unit name when the parameters give none. */
  brand: string;
  unit?: { name?: string; pieces?: number };
  /** Photo of each bundle by quantity, as the conversion asks for it (see bundleImageKey). */
  images: Record<number, string>;
  /** Shopify cart link of each bundle by quantity. Without it the button stays disabled. */
  links?: Record<number, string>;
}
const LABELS: Record<string, [save: string, total: string, best: string, value: string, offer: string, shipping: string, buy: string, each: string, pieces: string]> = {
  nl: ["Bespaar", "Je bespaart", "BESTSELLER", "BESTE KEUZE", "AANBIEDING", "Gratis verzending", "Koop nu", "stuk", "delen"],
  en: ["Save", "You save", "BESTSELLER", "BEST VALUE", "OFFER", "Free shipping", "Buy now", "each", "pieces"],
  de: ["Spare", "Du sparst", "BESTSELLER", "BESTER WERT", "ANGEBOT", "Kostenloser Versand", "Jetzt kaufen", "Stück", "Teile"],
  fr: ["Économisez", "Vous économisez", "MEILLEURE VENTE", "MEILLEURE OFFRE", "OFFRE", "Livraison gratuite", "Acheter", "unité", "pièces"],
  es: ["Ahorra", "Ahorras", "MÁS VENDIDO", "MEJOR PRECIO", "OFERTA", "Envío gratis", "Comprar ahora", "unidad", "piezas"],
  it: ["Risparmia", "Risparmi", "PIÙ VENDUTO", "MIGLIOR PREZZO", "OFFERTA", "Spedizione gratuita", "Acquista ora", "pezzo", "pezzi"],
  pt: ["Poupa", "Poupas", "MAIS VENDIDO", "MELHOR PREÇO", "OFERTA", "Envio grátis", "Comprar agora", "unidade", "peças"],
  sv: ["Spara", "Du sparar", "BÄSTSÄLJARE", "BÄSTA VÄRDE", "ERBJUDANDE", "Fri frakt", "Köp nu", "st", "delar"],
  da: ["Spar", "Du sparer", "BESTSELLER", "BEDSTE VÆRDI", "TILBUD", "Gratis fragt", "Køb nu", "stk.", "dele"],
  nb: ["Spar", "Du sparer", "BESTSELGER", "BESTE VERDI", "TILBUD", "Gratis frakt", "Kjøp nå", "stk.", "deler"],
  fi: ["Säästä", "Säästät", "SUOSITUIN", "PARAS HINTA", "TARJOUS", "Ilmainen toimitus", "Osta nyt", "kpl", "osaa"],
  pl: ["Oszczędź", "Oszczędzasz", "BESTSELLER", "NAJLEPSZA CENA", "OFERTA", "Darmowa dostawa", "Kup teraz", "szt.", "części"],
};

/** The bundle cards. Rating and free shipping are shown only when the approved page says so. */
export function buildStoreBundles(lib: NonNullable<Library["bundles"]>, offers: StoreOffers, opts: { brandColour: string; image: (src: string) => string; pageText: string }) {
  const [save, totalSavings, bestseller, bestValue, standardOffer, freeShipping, buyNow, each, pieces] = LABELS[offers.locale.slice(0, 2).toLowerCase()] ?? LABELS.en;
  const bundles = [...offers.bundles].sort((a, b) => a.quantity - b.quantity);
  const pageText = opts.pageText.replace(/[\s\u00a0]+/g, " ");
  // The label may be glued to the score: "Utmerket4,7 2 000+" (Towella).
  const rating = pageText.match(/(?<![\d.,])([34][.,]\d)(?=\s*(?:\/\s*5|\s\d[\d ., ]*\+))/)?.[1];
  const config = {
    brandColor: /^#[0-9a-f]{6}$/i.test(opts.brandColour) ? opts.brandColour : "#514536",
    currency: offers.currency, locale: offers.locale,
    piecesPerSet: offers.unit?.pieces ?? 1, showPieces: Boolean(offers.unit?.pieces),
    rating: rating ? Number(rating.replace(",", ".")) : 0, showRating: Boolean(rating),
    freeShipping: pageText.toLowerCase().includes(freeShipping.toLowerCase()), showTotalSavings: true,
    bestsellerQuantity: bundles.length > 1 ? bundles[1].quantity : 0, autoBestValue: bundles.length > 1,
    offers: bundles.map((b) => ({
      quantity: b.quantity, price: b.price, originalPrice: b.compareAtPrice,
      image: offers.images[b.quantity] ? opts.image(offers.images[b.quantity]) : "", checkoutUrl: offers.links?.[b.quantity] ?? "",
    })),
    labels: { set: offers.unit?.name || `x ${offers.brand}`, unit: offers.unit?.name || each, pieces, save, totalSavings, bestseller, bestValue, standardOffer, freeShipping, buyNow },
  };
  return lib.html.replace("__BUNDLES_CONFIG__", () => JSON.stringify(config, null, 4).replace(/</g, "\\u003c"));
}
