// Section 5: turns the approved layout of a page (funnelishLayout.ts) into the native
// Funnelish editor config, starting from the duplicated page's own config.
// Pure functions only: no network, no browser. The editor later renders the html from
// this same config when it saves, so html and config come from one composition.
import { readFileSync } from "node:fs";
import type { LayoutNode, LayoutStyle, Box4 } from "./funnelishLayout.js";
import { buildComparison, buildReviews, buildStoreBundles, detectComparison, detectReviews, reviewsGridId, type Library, type StoreOffers } from "./funnelishLibrary.js";
import { reviewsCarouselCss } from "./libraryAdaptation.js";

type Json = any;
export interface NativeConfig {
  editor: { content: Json };
  page: Json;
  mode: string;
  editor_version: string;
  struct_version: string;
  [k: string]: Json;
}
export interface ConvertOptions {
  /** Funnelish URL for an approved image, or null when it cannot be made reachable. */
  asset(src: string): string | null;
  /** Override id generation (tests). */
  newId?: () => number;
  /** Reference structures (funnelish-library/components) for known blocks. */
  library?: Library;
  /** Brand name, for the comparison table header. */
  productName?: string;
  /** Brand colour; by default the colour of the approved CTAs. */
  brandColour?: string;
  /** Funnel page (advertorial, content, checkout…): theme rules apply per page. */
  page?: string;
  /** Shopify variant of the sales page: the bundles that go under the comments. */
  storeOffers?: StoreOffers;
  /** Market of the page, for what the template brings from its own (Dutch) market. */
  locale?: string;
  /** Our own page script (today's date, dynamicDate.ts): kept in a custom-code block,
   *  where Funnelish runs it. Competitor scripts never get here. */
  pageScript?: string;
}
export interface ConvertReport {
  kept: number;
  patched: number;
  created: number;
  removed: number[];
  hidden: number;
  placeholders: string[];
  fallbacks: string[];
  /** Blocks rebuilt from a reference structure of the library. */
  library: string[];
  warnings: string[];
}

const PROTOTYPES: Record<string, Json> = JSON.parse(
  readFileSync(new URL("./funnelishPrototypes.json", import.meta.url), "utf8"),
);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const state = (n: Json) => n.parent_states.default.states.default;
const styleOf = (n: Json) => state(n).style;
const MOBILE_GUTTER = 10;
/** The narrowest common phone the pages must fit (iPhone SE/mini). */
const PHONE_WIDTH = 375;
const COLS = ["one", "two", "three", "four", "five", "six"];

export function walkConfig(node: Json, visit: (n: Json, parent: Json | null) => void, parent: Json | null = null) {
  visit(node, parent);
  for (const c of node.children ?? []) {
    if (c && typeof c === "object" && c.id === undefined && Array.isArray(c.children)) {
      for (const g of c.children) walkConfig(g, visit, node);
    } else if (c && typeof c === "object") walkConfig(c, visit, node);
  }
}

const box = (b?: Box4) => (b ? { top: b.top, left: b.left, right: b.right, bottom: b.bottom } : undefined);
const sameBox = (a?: Box4, b?: Box4) => !!a && !!b && a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
const visibleColour = (c?: string) => (c && c !== "transparent" ? c : null);

function font(s: LayoutStyle, base: Json = {}) {
  return {
    ...base,
    fontFamily: s.fontFamily || base.fontFamily || "",
    fontSize: s.fontSize ?? base.fontSize,
    color: s.color || base.color || null,
    fontStyling: {
      ...(base.fontStyling ?? {}),
      bold: (s.fontWeight ?? 400) >= 600,
      italic: s.fontStyle === "italic",
    },
    textAlign: s.textAlign === "start" ? "left" : s.textAlign === "end" ? "right" : s.textAlign || base.textAlign || "left",
  };
}

/** Mobile overrides: only what differs from desktop, as the editor stores them. */
function mobileOverrides(d: LayoutStyle, m: LayoutStyle | undefined, kind: string) {
  const out: Json = {};
  if (!m) return out;
  if (/paragraph|headline|button|faq/.test(kind)) {
    const f: Json = {};
    if (m.fontSize && m.fontSize !== d.fontSize) f.fontSize = m.fontSize;
    if (m.fontFamily && m.fontFamily !== d.fontFamily) f.fontFamily = m.fontFamily;
    if (m.textAlign && m.textAlign !== d.textAlign) f.textAlign = m.textAlign === "start" ? "left" : m.textAlign === "end" ? "right" : m.textAlign;
    if (m.color && m.color !== d.color) f.color = m.color;
    const bold = (m.fontWeight ?? d.fontWeight ?? 400) >= 600;
    const italic = (m.fontStyle ?? d.fontStyle) === "italic";
    if (bold !== ((d.fontWeight ?? 400) >= 600) || italic !== (d.fontStyle === "italic")) f.fontStyling = { bold, italic };
    out.font = f;
    if (m.lineHeight && m.lineHeight !== d.lineHeight) out.lineHeight = { append: "x", placeholder: "normal", number: m.lineHeight, min: 0 };
    if (m.letterSpacing !== undefined && m.letterSpacing !== d.letterSpacing) out.letterSpacing = { append: "px", placeholder: "normal", number: m.letterSpacing };
  }
  if (!sameBox(d.padding, m.padding) && m.padding) out.padding = box(m.padding);
  if (!sameBox(d.margin, m.margin) && m.margin) out.margin = box(m.margin);
  if (kind === "container" && m.direction && m.direction !== d.direction) out.orientation = m.direction.startsWith("column") ? "column" : "row";
  return out;
}

/** On phones, content never touches the screen edge (user's rule, LICOES 27 and 2026-12-20):
 *  every box, text, button and image keeps at least 10px on each side, counting what the rows,
 *  container columns and containers around it already give (padding and margin) and the
 *  block's own margin (and padding, for text). Missing space becomes the block's phone margin.
 *  Inside a side-by-side container only the first column touches the left edge and only the
 *  last one the right edge. Boxes from the approved page move in whole; template boxes keep their
 *  place and their content is measured. Custom code keeps its own layout. Before 2026-12-20 this walked
 *  only blocks placed from the approved page and never entered container columns (their
 *  slots carry type "%"/"px"), so texts inside containers stayed glued to the screen edge. */
export function phoneGutter(content: Json, created: Set<number> = new Set()) {
  const side = (b: Json, k: "left" | "right") => (typeof b?.[k] === "number" ? b[k] : Number(b?.[k]) || 0);
  const styleAt = (n: Json): Json | undefined => n?.parent_states?.default?.states?.default?.style;
  const pick = (n: Json, key: "padding" | "margin") => { const st = styleAt(n) ?? {}; return st.mobile?.[key] ?? st.desktop?.[key]; };
  const TEXT = new Set(["paragraph", "headline", "text", "list"]);
  const BLOCK = new Set([...TEXT, "button", "buttonV2", "image", "video", "imageSlider"]);
  const descend = (n: Json, left: number, right: number) => {
    const kids = (n.children ?? []).filter((c: Json) => c && typeof c === "object");
    const st = styleAt(n) ?? {};
    const sideBySide = n.type === "container" && (st.mobile?.orientation ?? st.desktop?.orientation) === "row" && kids.length > 1;
    kids.forEach((slot: Json, i: number) => {
      const l = sideBySide && i > 0 ? Infinity : left, r = sideBySide && i < kids.length - 1 ? Infinity : right;
      if (!slot.type || slot.type === "%" || slot.type === "px") return descend(slot, l + side(slot.padding, "left"), r + side(slot.padding, "right"));
      // Not on phones (the advertorial sidebar, desktop-only rows): nothing to keep from the edge.
      const shown = styleAt(slot);
      if (shown && (shown.mobile?.visible ?? shown.desktop?.visible) === false) return;
      if (slot.type === "row") {
        const p = pick(slot, "padding"), m = pick(slot, "margin");
        return descend(slot, l + side(p, "left") + side(m, "left"), r + side(p, "right") + side(m, "right"));
      }
      // Template boxes (full-width feature bands, the navbar) keep their place: what they hold is measured.
      if (slot.type === "container" && !created.has(slot.id)) {
        const p = pick(slot, "padding"), m = pick(slot, "margin");
        return descend(slot, l + side(m, "left") + side(p, "left"), r + side(m, "right") + side(p, "right"));
      }
      if (slot.type !== "container" && !BLOCK.has(slot.type)) return;
      const own = styleAt(slot);
      if (!own) return;
      // A text's padding counts only when nothing draws its box (border, background); a container's is inside its box.
      const look = own.mobile ?? {}, base = own.desktop ?? {};
      const drawn = Number((look.border ?? base.border)?.width) > 0 || !/^(|transparent|#?([0-9a-f]{6}00|0000))$/i.test(String(look.backgroundColor ?? base.backgroundColor ?? "").trim());
      const m = pick(slot, "margin"), p = TEXT.has(slot.type) && !drawn ? pick(slot, "padding") : null;
      // A negative margin is the template's own overlap: that side stays as it is.
      const needL = side(m, "left") < 0 ? 0 : Math.max(0, MOBILE_GUTTER - (l + side(m, "left") + side(p, "left")));
      const needR = side(m, "right") < 0 ? 0 : Math.max(0, MOBILE_GUTTER - (r + side(m, "right") + side(p, "right")));
      if (needL || needR)
        own.mobile = { ...(own.mobile ?? {}), margin: { top: m?.top ?? 0, right: side(m, "right") + needR, bottom: m?.bottom ?? 0, left: side(m, "left") + needL } };
      // A picture wider than a 375px phone leaves through both edges (Enery Saver: 395px, 2026-12-20):
      // it shrinks to the room left between the gutters, keeping its proportions.
      if (slot.type === "image" && Number.isFinite(l) && Number.isFinite(r)) {
        const size = own.mobile?.size ?? own.desktop?.size, w = Number(size?.width), h = Number(size?.height);
        const room = PHONE_WIDTH - (l + r + side(m, "left") + needL + side(m, "right") + needR);
        if (w > room && room > 0)
          own.mobile = { ...(own.mobile ?? {}), size: { ...size, width: String(room), ...(h > 0 ? { height: String(Math.round((h * room) / w)) } : {}) } };
      }
      // A box from the approved page moves in as a whole (its background and border too); what it holds is then measured from it.
      if (slot.type === "container") {
        const p = pick(slot, "padding");
        descend(slot, l + side(m, "left") + needL + side(p, "left"), r + side(m, "right") + needR + side(p, "right"));
      }
    });
  };
  for (const section of content.children ?? []) if (section?.type === "section") descend(section, 0, 0);
}

/** The sticky CTA bar keeps the template's orange; it takes a light tint of the product's
 *  theme colour instead, so the theme-coloured button on it still stands out. */
export function tintStickyBars(content: Json, brandColour: string) {
  if (!/^#[0-9a-f]{6}$/i.test(brandColour)) return;
  const tint = "#" + [1, 3, 5].map((i) => Math.round(parseInt(brandColour.slice(i, i + 2), 16) * 0.15 + 255 * 0.85).toString(16).padStart(2, "0")).join("").toUpperCase();
  walkConfig(content, (n) => {
    const d = n.parent_states?.default?.states?.default?.style?.desktop;
    if (d?.sticky?.enabled && d.backgroundColor && !/^#?f{3,6}$/i.test(d.backgroundColor)) d.backgroundColor = tint;
  });
}

const rgbOf = (c: string) => {
  const m = String(c || "").match(/^#?([0-9a-f]{6})/i);
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
};
const hexOf = (rgb: number[]) => "#" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
/** Share `f` of the colour over white (tints) or over black when f > 1 is not wanted: darken via `dark`. */
const tintOf = (rgb: number[], f: number) => hexOf(rgb.map((v) => v * f + 255 * (1 - f)));
/** The theme's own hue and saturation at 95% lightness (#003E2E → #E8FFF9, the user's #E8FFFA). */
const paleOf = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), dl = max - min;
  const l0 = (max + min) / 2, sat = dl ? dl / (1 - Math.abs(2 * l0 - 1)) : 0;
  const h = !dl ? 0 : max === r ? ((g - b) / dl + 6) % 6 : max === g ? (b - r) / dl + 2 : (r - g) / dl + 4;
  const L = 0.955, c = (1 - Math.abs(2 * L - 1)) * sat, x = c * (1 - Math.abs((h % 2) - 1)), m = L - c / 2;
  const [p, q, t] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return hexOf([p, q, t].map((v) => (v + m) * 255));
};
const darkOf = (rgb: number[], f: number) => hexOf(rgb.map((v) => v * (1 - f)));
const saturated = (c?: string | null) => {
  const rgb = rgbOf(c || "");
  if (!rgb) return false;
  return Math.max(...rgb) - Math.min(...rgb) > 40; // not white, grey or black
};
/** Near-black CTA fills of the template (#202020): the user recoloured them too (Signals Remover, 2026-12-20). */
const darkFill = (c?: string | null) => {
  const rgb = rgbOf(c || "");
  return Boolean(rgb) && Math.max(...rgb!) < 80 && !/^#?0{6}00$/i.test(String(c));
};

/** The product's theme colour on what the template and the competitor brought in their own
 *  colours (user's hand edits on Enery Saver, 2026-12-20): every coloured CTA of the
 *  advertorial and the sales page, the template's custom-code colour variables (stock bar
 *  --brand-color, checkout bundles --brand…, template green #319364) and the sales FAQ,
 *  which starts closed. Upsell and thank-you pages are left as they are. */
export function themeNatives(content: Json, brandColour: string, page?: string) {
  const rgb = rgbOf(brandColour);
  if (!rgb || !page || !["advertorial", "content", "checkout"].includes(page)) return;
  const brand = hexOf(rgb);
  const dark = (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 < 150;
  const vars: Record<string, string> = {
    "--brand": brand,
    "--brand-color": brand,
    "--brand-dark": darkOf(rgb, 0.25),
    "--background": tintOf(rgb, 0.08),
    "--proof-background": tintOf(rgb, 0.15),
    "--proof-border": tintOf(rgb, 0.2),
    "--divider": tintOf(rgb, 0.25),
  };
  walkConfig(content, (n) => {
    const d = n.parent_states?.default?.states?.default?.style?.desktop;
    if (!d) return;
    if ((n.type === "button" || n.type === "buttonV2") && page !== "checkout" && (saturated(d.backgroundColor) || darkFill(d.backgroundColor))) {
      d.backgroundColor = brand;
      if (dark && d.font?.color && !/^#?(f{3}|f{6}|f6f9fe)$/i.test(String(d.font.color).trim())) d.font.color = "#FFFFFF";
    }
    if (n.type === "custom" && typeof d.html === "string")
      d.html = d.html
        .replace(/(--[a-z-]+)(\s*:\s*)#[0-9a-f]{3,8}\b/gi, (m: string, name: string, sep: string) => (vars[name.toLowerCase()] ? name + sep + vars[name.toLowerCase()] : m))
        .replace(/#319364\b/gi, brand);
    if (n.type === "faq" && page === "content") d.isActive = { booleanValue: false };
    // Light coloured boxes of the competitor (ingredient cards #EDFAF7 on Signals Remover) take a light
    // tint of the theme instead, as the user did by hand (#E8FFFA, 2026-12-20). Grey and white stay.
    if (n.type === "container" && page !== "checkout") {
      const bg = rgbOf(d.backgroundColor), alpha = String(d.backgroundColor || "").replace(/^#/, "").slice(6, 8);
      if (bg && (!alpha || alpha.toLowerCase() === "ff") && Math.min(...bg) > 215 && Math.max(...bg) - Math.min(...bg) > 8)
        d.backgroundColor = paleOf(rgb);
    }
  });
}

/** Advertorial section titles (26px paragraphs) sat flush against the column edge: the
user gave each 10px left and right by hand (Enery Saver, 2026-12-20). */
export function advertorialTitleGutters(content: Json, page?: string) {
  if (page !== "advertorial") return;
  walkConfig(content, (n) => {
    const d = n.parent_states?.default?.states?.default?.style?.desktop;
    if (!d || !["paragraph", "headline"].includes(n.type) || Number(d.font?.fontSize) < 22 || !d.padding) return;
    if (!Number(d.padding.left) && !Number(d.padding.right)) d.padding = { ...d.padding, left: 10, right: 10 };
  });
}

export function convertPage(target: NativeConfig, layout: LayoutNode, opts: ConvertOptions) {
  const report: ConvertReport = { kept: 0, patched: 0, created: 0, removed: [], hidden: 0, placeholders: [], fallbacks: [], library: [], warnings: [] };
  const created = new Set<number>();
  const work: NativeConfig = clone(target);
  const original = new Map<string, Json>();
  walkConfig(work.editor.content, (n) => {
    if (n.id !== undefined && n.type) original.set(String(n.id), n);
  });
  const used = new Set<string>();
  const ids = new Set([...original.keys()]);
  const newId =
    opts.newId ??
    (() => {
      let id: number;
      do id = 100000 + Math.floor(Math.random() * 899999);
      while (ids.has(String(id)));
      ids.add(String(id));
      return id;
    });

  const templateNode = (l: LayoutNode) => (!l.scope && l.eid && original.has(l.eid) && !used.has(l.eid) ? original.get(l.eid) : undefined);

  const applyVisibility = (n: Json, l: LayoutNode, fromTemplate: boolean) => {
    const st = styleOf(n);
    st.desktop ??= {};
    st.mobile ??= {};
    let hideD: boolean, hideM: boolean;
    if (fromTemplate) {
      // Template visibility belongs to the template, except samples the composition hid.
      hideD = hideM = !!l.sample;
      if (!hideD) return;
    } else {
      hideD = !!l.style.desktop.hidden;
      hideM = l.style.mobile ? !!l.style.mobile.hidden : hideD;
    }
    if (hideD) st.desktop.visible = false;
    if (hideM) st.mobile.visible = false;
    if (hideD || hideM) {
      st.responsive = { ...(st.responsive ?? {}), visible: true };
      report.hidden++;
    }
  };

  const link = (l: LayoutNode, existing?: Json) => {
    const href = l.originalHref || "";
    // The approved page already sent this link to our own funnel (section 4 rewrote the
    // competitor's checkout URL to our next page): it is our next step, never the
    // competitor's original URL (Zenvia, 2026-12-19: a CTA went to the competitor's checkout).
    const approved = l.href || "";
    if (/^\/api\/workflows\//.test(approved) || /#next-step$/.test(approved))
      return existing ?? [{ url: "", target: "_blank", action: "next-step" }];
    if (!href || href === "#next-step" || /^\/api\/workflows\//.test(href) || /#next-step$/.test(href))
      return existing ?? [{ url: "", target: "_blank", action: "next-step" }];
    if (/^https?:\/\//i.test(href)) return [{ url: href, target: "_blank", action: "goto-url" }];
    if (href.startsWith("#")) return [{ element: href, target: "", url: "", action: "goto-element" }];
    return existing ?? [{ url: "", target: "_blank", action: "next-step" }];
  };

  // Images referenced inside approved HTML (paragraphs, custom code, buttons).
  const html = (value: string | undefined) =>
    (value ?? "").replace(ASSET_IN_HTML, (all, a?: string, b?: string) => {
      const src = (a ?? b)!;
      const url = imageUrl(src, "imagem no texto");
      return url ? all.replace(src, url) : all;
    });
  const imageUrl = (src: string, what: string) => {
    if (!src || src.startsWith("data:")) return "";
    const url = opts.asset(src);
    if (!url) report.placeholders.push(what + ": " + src);
    return url ?? "";
  };
  const productImage = (l: LayoutNode, src: string | undefined, what: string) => {
    const url = src ? imageUrl(src, what) : "";
    if (!url && l.requiredProductImage) throw Error("A imagem principal aprovada não tem um ficheiro disponível no Funnelish. Verifica o ficheiro do hero e o envio para a galeria.");
    return url;
  };

  // ---------- template nodes: keep the native node, update the approved fields ----------
  const patchTemplate = (n: Json, l: LayoutNode) => {
    used.add(String(n.id));
    const st = styleOf(n);
    let changed = false;
    if ((n.type === "paragraph" || n.type === "headline") && l.html !== undefined && l.html !== n.content) {
      n.content = html(l.html);
      changed = true;
    }
    if (n.type === "image" && l.img) {
      const url = productImage(l, l.img.src, "imagem " + n.id);
      if (url && url !== st.desktop.image) {
        st.desktop.image = url;
        changed = true;
      }
      if (l.img.alt && l.img.alt !== st.desktop.alt) st.desktop.alt = l.img.alt;
    }
    if (n.type === "button" && l.text !== undefined && l.text !== st.desktop.content) {
      st.desktop.content = l.text;
      changed = true;
    }
    if (n.type === "button" && l.subtitle !== undefined && (st.desktop.subHeadline ?? "") !== l.subtitle) {
      st.desktop.subHeadline = l.subtitle;
      changed = true;
    }
    if (n.type === "faq" && l.open !== undefined && st.desktop.isActive?.booleanValue !== l.open) {
      st.desktop.isActive = { booleanValue: l.open };
      changed = true;
    }
    if (n.type === "buttonV2" && l.html !== undefined) {
      const inner = html(l.html.replace(/^<div class="btn-headline">([\s\S]*)<\/div>$/, "$1"));
      if (inner !== n.content) {
        n.content = inner;
        changed = true;
      }
    }
    if ((n.type === "button" || n.type === "buttonV2") && visibleColour(l.style.desktop.backgroundColor) && l.style.desktop.backgroundColor !== st.desktop.backgroundColor) {
      st.desktop.backgroundColor = l.style.desktop.backgroundColor;
      changed = true;
    }
    if (n.type === "faq" && l.title !== undefined) {
      if (l.title !== st.desktop.title) {
        st.desktop.title = l.title;
        changed = true;
      }
      const body = n.children?.[0];
      if (body && l.html !== undefined && body.type === "paragraph" && body.content !== l.html) {
        body.content = html(l.html);
        changed = true;
      }
    }
    if (n.type === "imageSlider" && (l.slides?.length || l.requiredProductImage)) {
      const sources = l.slides ?? [];
      const primary = productImage(l, sources[0], "primeiro slide " + n.id);
      const slides = n.content?.slides ?? [];
      sources.forEach((src, i) => {
        const url = i === 0 ? primary : imageUrl(src, "slide " + n.id);
        if (!url) return;
        if (slides[i]) {
          if (slides[i].img !== url) (slides[i].img = url), (changed = true);
        } else {
          slides.push({ id: Date.now() + i, selected: true, headline: "", subHeadline: "", img: url });
          changed = true;
        }
      });
      if (slides.length > sources.length) {
        slides.length = sources.length;
        changed = true;
      }
      n.content = { ...(n.content ?? {}), slides };
    }
    if (n.type === "custom" && l.html !== undefined && typeof st.desktop.html === "string") {
      // Custom code is kept: only its text is the approved copy (e.g. a stock bar label).
      // Digits are left out: counters and progress bars animate at runtime.
      // The template's own widget with the approved (translated) words: same markup, same order.
      const words = replaceTexts(st.desktop.html, l.html);
      if (words !== null && words !== st.desktop.html) (st.desktop.html = words), (changed = true);
      const before = textOf(st.desktop.html).replace(/\d+/g, "#"), after = textOf(l.html).replace(/\d+/g, "#");
      if (before && after && before !== after) report.warnings.push(`custom ${n.id}: texto difere do aprovado (mantido o código nativo)`);
    }
    applyVisibility(n, l, true);
    if (changed) report.patched++;
    else report.kept++;
  };

  // ---------- new native nodes from approved (competitor) content ----------
  const fresh = (type: string, l: LayoutNode, parent: number) => {
    const n = clone(PROTOTYPES[type]);
    n.id = newId();
    if ("parent" in n || type !== "section") n.parent = parent;
    report.created++;
    created.add(n.id);
    const st = styleOf(n);
    const d = l.style.desktop;
    if (d.margin && "margin" in st.desktop) st.desktop.margin = box(d.margin);
    if (d.padding && "padding" in st.desktop) st.desktop.padding = box(d.padding);
    const bg = visibleColour(d.backgroundColor);
    if ("backgroundColor" in st.desktop || type === "section" || type === "container") st.desktop.backgroundColor = bg ?? (type === "section" ? "" : null);
    if (d.radius && st.desktop.border?.radius) for (const k of ["topLeft", "topRight", "bottomRight", "bottomLeft"]) st.desktop.border.radius[k] = d.radius;
    if (d.borderWidth && d.borderStyle && d.borderStyle !== "none" && st.desktop.border) {
      Object.assign(st.desktop.border, { width: d.borderWidth, color: d.borderColor, style: d.borderStyle });
      // Only the approved sides (a left accent bar, a rule under a title, a row separator).
      if (d.borderSides) st.desktop.border.sides = { top: d.borderSides.top, left: d.borderSides.left, right: d.borderSides.right, bottom: d.borderSides.bottom };
    }
    if (d.shadow && ("shadows" in st.desktop || type === "container")) {
      const { x, y, blur, spread, color, inset } = d.shadow;
      st.desktop.shadows = [{ angle: Math.round((Math.atan2(y, x) * 180) / Math.PI), distance: Math.round(Math.hypot(x, y)), blur, spread, color, type: inset ? "inset" : "" }];
    }
    if (d.backgroundImage) {
      const url = imageUrl(d.backgroundImage, "fundo " + type);
      if (url) st.desktop.backgroundImage = url;
    }
    st.mobile = { ...(st.mobile ?? {}), ...mobileOverrides(d, l.style.mobile, type) };
    applyVisibility(n, l, false);
    return n;
  };

  const text = (type: "paragraph" | "headline", l: LayoutNode, parent: number) => {
    const n = fresh(type, l, parent);
    const st = styleOf(n), d = l.style.desktop;
    n.content = html(l.html);
    st.desktop.font = font(d, st.desktop.font);
    if (d.textTransform) st.desktop.font.fontStyling.textTransform = d.textTransform;
    if (d.lineHeight) st.desktop.lineHeight = { append: "x", placeholder: "normal", number: d.lineHeight, min: 0 };
    if (d.letterSpacing) st.desktop.letterSpacing = { append: "px", placeholder: "normal", number: d.letterSpacing };
    return n;
  };

  const image = (l: LayoutNode, parent: number) => {
    const n = fresh("image", l, parent);
    const st = styleOf(n), d = l.style.desktop;
    st.desktop.image = productImage(l, l.img?.src, "imagem nova");
    st.desktop.alt = l.img?.alt ?? "";
    const w = l.img?.width ?? 0, pw = d.slotWidth || d.parentWidth || d.width || 0;
    // Keep the approved geometry: an explicit width when the image is narrower than its slot,
    // and the height when the image cannot be shown (empty component with the same space).
    // Narrower than its slot: a max width, so the image still shrinks on small screens.
    st.desktop.size = { width: null, height: !st.desktop.image && l.img?.height ? l.img.height : null };
    // Shown with other proportions than the file (object-fit): keep the approved box.
    const nat = l.img?.naturalWidth && l.img.naturalHeight ? l.img.naturalWidth / l.img.naturalHeight : 0;
    if (nat && w && l.img!.height && Math.abs(w / l.img!.height - nat) / nat > 0.15) {
      st.desktop.size = { width: null, height: l.img!.height };
      st.desktop.fitImage = l.img!.fit === "cover" ? "cover" : "contain";
    }
    if (w && pw && w < pw * 0.95) st.desktop.maxWidth = { append: "px", placeholder: "none", number: w };
    const m = l.style.mobile;
    const mw = m?.imgWidth ?? 0, mpw = m?.slotWidth || m?.parentWidth || m?.width || 0;
    if (m && mw && mpw && mw < mpw * 0.95 && mw !== w) st.mobile.maxWidth = { append: "px", placeholder: "none", number: mw };
    st.desktop.align = d.textAlign === "left" || d.justifyContent === "flex-start" ? "left" : d.textAlign === "right" ? "right" : "center";
    if (l.originalHref) state(n).interaction = { onClick: link(l) };
    return n;
  };

  const button = (l: LayoutNode, parent: number) => {
    const type = l.kind === "buttonV2" ? "buttonV2" : "button";
    const n = fresh(type, l, parent);
    const st = styleOf(n), d = l.style.desktop;
    if (type === "buttonV2") n.content = html(l.html).replace(/^<div class="btn-headline">([\s\S]*)<\/div>$/, "$1");
    else {
      st.desktop.content = l.text ?? "";
      st.desktop.subHeadline = l.subtitle ?? "";
    }
    st.desktop.font = font(d, st.desktop.font);
    if (d.lineHeight && st.desktop.lineHeight) st.desktop.lineHeight = { append: "x", placeholder: "normal", number: d.lineHeight, min: 0 };
    const slot = d.slotWidth || d.parentWidth || 0;
    const full = !!(d.width && slot && d.width >= slot * 0.95);
    st.desktop.align = full ? "stretch" : "center";
    if (type === "buttonV2" && !full && d.width) st.desktop.maxWidth = { append: "px", placeholder: "none", number: d.width };
    state(n).interaction = { onClick: link(l) };
    return n;
  };

  const element = (l: LayoutNode, parent: number): Json[] => {
    const t = templateNode(l);
    // Samples the composition hid inside approved content are not part of the page.
    if (!t && l.sample) return [];
    // Template samples hidden on the sales page (stock bar, "BESTEL SNEL", the Veloma comments) only
    // left hidden Dutch code behind (user, 2026-12-25).
    if (t && l.sample && opts.page === "content") return [];
    // iDEAL, Bancontact and bpost are Dutch and Belgian: no other market gets the template's strip.
    if (t && opts.locale && !/^(nl|fr-BE)/i.test(opts.locale) && MARKET_LOGOS.test(String(styleOf(t).desktop?.image ?? ""))) return [];
    if (t) {
      if (t.type === "container") return [containerFromTemplate(t, l)];
      patchTemplate(t, l);
      return [t];
    }
    switch (l.kind) {
      case "headline":
      case "paragraph":
        return [text(l.kind, l, parent)];
      case "image":
        return [image(l, parent)];
      case "button":
      case "buttonV2":
        return [button(l, parent)];
      case "container":
        return [container(l, parent)];
      case "spacer": {
        const n = fresh("spacer", l, parent), st = styleOf(n);
        st.desktop.widthNumber = { number: l.style.desktop.borderWidth || 1 };
        st.desktop.color = visibleColour(l.style.desktop.borderColor) ?? "#7E7E7E";
        return [n];
      }
      case "faq": {
        const n = fresh("faq", l, parent), st = styleOf(n);
        st.desktop.title = l.title ?? "";
        st.desktop.isActive = { booleanValue: !!l.open };
        st.desktop.font = font(l.style.desktop, st.desktop.font);
        const body = n.children[0];
        body.id = newId();
        body.parent = n.id;
        body.content = html(l.html);
        return [n];
      }
      case "imageSlider": {
        const n = fresh("imageSlider", l, parent);
        const primary = productImage(l, l.slides?.[0], "primeiro slide novo");
        n.content = { slides: (l.slides ?? []).map((s, i) => ({ id: Date.now() + i, selected: true, headline: "", subHeadline: "", img: i === 0 ? primary : imageUrl(s, "slide novo") })).filter((s) => s.img) };
        return [n];
      }
      case "custom":
      case "unknown": {
        if (!l.html) return [];
        const n = fresh("custom", l, parent);
        styleOf(n).desktop.html = l.mobileHtml ? byViewport(sanitizeCustom(html(l.html)), sanitizeCustom(html(l.mobileHtml))) : sanitizeCustom(html(l.html));
        if (l.kind === "unknown") report.fallbacks.push(`bloco sem tipo nativo convertido em código: ${(l.text ?? "").slice(0, 60)}`);
        return [n];
      }
      case "native":
        report.warnings.push(`componente nativo do concorrente ignorado (${l.eid}): só os do template são mantidos`);
        return [];
      case "section":
      case "row":
      case "scope":
        // A competitor section nested inside a column becomes containers.
        return nested(l, parent);
      default:
        return [];
    }
  };

  // Each slot carries its index, as the editor writes them: the editor pairs the phone widths
  // (mobile.children[].index) with these.
  const slotsFor = (widths: number[]) =>
    widths.map((w, i) => ({ width: widths.length === 1 || !w ? "" : String(Math.round(w)), type: "%", ...(i === 0 ? { content: "1" } : { name: "", value: 30 }), index: i }));

  // Full-width boxes on phones. The editor reads mobile.children only when style.responsive.children
  // is set (it sets it itself when a width is changed on mobile); without it the editor kept the
  // desktop 48% on phones while the published page was right (Zenvia, 2026-12-18: 165px column).
  const phoneWidths = (st: any, count: number) => {
    st.mobile = { ...(st.mobile ?? {}), orientation: "column", children: Array.from({ length: count }, (_, i) => ({ width: 100, type: "%", index: i })) };
    st.responsive = { ...(st.responsive ?? {}), children: true };
  };

  const container = (l: LayoutNode, parent: number) => {
    const n = fresh("container", l, parent), st = styleOf(n), d = l.style.desktop;
    const dom = l.children.filter((c) => c.kind === "box");
    const order = l.visualOrder ?? dom.map((_, i) => i);
    const boxes = order.map((i) => dom[i]);
    const widths = boxes.length ? order.map((i) => l.widths?.[i] ?? 0) : [0];
    const slots = slotsFor(widths);
    st.desktop.children = clone(slots);
    st.desktop.orientation = d.direction?.startsWith("column") ? "column" : "row";
    st.desktop.align = d.alignItems === "center" ? "center" : d.alignItems === "flex-end" || d.alignItems === "end" ? "end" : "start";
    st.desktop.font = font(d, st.desktop.font);
    // Narrower than its slot (a card): max width, centred when the approved margins were equal.
    const slot = d.slotWidth || 0;
    if (d.width && slot && (d.maxWidth || d.width < slot * 0.9)) {
      st.desktop.minMaxWidth = { min: null, max: d.maxWidth && d.maxWidth < slot ? d.maxWidth : d.width };
      const m = st.desktop.margin;
      if (m && Math.abs(m.left - m.right) <= 2 && m.left > 0) {
        m.left = m.right = 0; // the parent box aligns it (align: center)
      }
    }
    n.children = slots.map((s, i) => ({ ...s, children: boxes[i] ? flat(boxes[i].children, n.id) : [] }));
    // Stacked on phones: every box takes the full width (the desktop % would halve the cards).
    if (st.mobile?.orientation === "column" && slots.length > 1) phoneWidths(st, slots.length);
    // The approved gap between the boxes: a native container has none, so the blocks of every
    // box after the first keep it as a margin (side by side: left; stacked: top), per device.
    const m = l.style.mobile, rowOnPhone = (m?.direction ?? d.direction ?? "row").startsWith("row");
    n.children.slice(1).forEach((slot: Json) => {
      const first = slot.children?.[0];
      if (!first?.parent_states) return;
      const fs = styleOf(first), base = fs.desktop.margin ?? { top: 0, right: 0, bottom: 0, left: 0 };
      if (!("margin" in fs.desktop)) return;
      const row = st.desktop.orientation === "row";
      const dGap = row ? d.columnGap ?? 0 : d.rowGap ?? 0;
      if (dGap) fs.desktop.margin = { ...base, ...(row ? { left: (base.left ?? 0) + dGap } : { top: (base.top ?? 0) + dGap }) };
      const pGap = rowOnPhone ? m?.columnGap ?? 0 : m?.rowGap ?? 0;
      const pm = fs.mobile?.margin ?? base;
      fs.mobile = { ...(fs.mobile ?? {}), margin: { ...pm, left: rowOnPhone ? (base.left ?? 0) + pGap : base.left ?? 0, top: rowOnPhone ? base.top ?? 0 : (base.top ?? 0) + pGap } };
    });
    // Native slot percentages alone shrink a scrolling row to fit all cards and
    // cannot represent a wrapping grid. Preserve the measured layout per viewport.
    if (l.scope && slots.length > 1) {
      const selector = `.el-${n.id}.container`;
      const geometry = (s: LayoutStyle | undefined, widths: number[] | undefined) => {
        if (!s) return "";
        if (s.display?.includes("grid") && s.gridColumns) {
          return `${selector}{display:grid!important;grid-template-columns:repeat(${s.gridColumns},minmax(0,1fr))!important;gap:${s.rowGap ?? 0}px ${s.columnGap ?? 0}px!important}${selector}>.container-box{width:auto!important;max-width:none!important;min-width:0!important;box-sizing:border-box}`;
        }
        const scroll = /^(auto|scroll)$/.test(s.overflowX ?? "");
        const wrap = /^(wrap|wrap-reverse)$/.test(s.flexWrap ?? "");
        if ((scroll || wrap) && s.direction?.startsWith("row")) {
          const basis = order.map(i => widths?.[i] ?? 100 / slots.length);
          return `${selector}{display:flex!important;flex-direction:row!important;flex-wrap:${scroll ? "nowrap" : s.flexWrap}!important;${scroll ? "overflow-x:auto!important;" : ""}max-width:100%;min-width:0;gap:${s.rowGap ?? 0}px ${s.columnGap ?? 0}px!important}` +
            basis.map((width, i) => `${selector}>.container-box:nth-child(${i + 1}){flex:0 0 ${Math.max(1, width)}%!important;width:${Math.max(1, width)}%!important;max-width:none!important;min-width:0!important;box-sizing:border-box}`).join("");
        }
        return "";
      };
      // One row of columns, or a stack: the native widths already say it, no code needed.
      const native = (s: LayoutStyle | undefined, widths?: number[]) => {
        if (!s) return true;
        if (s.display?.includes("grid")) return s.gridColumns === 1 || s.gridColumns === slots.length;
        if (/^(auto|scroll)$/.test(s.overflowX ?? "")) return false;
        // flex-wrap that never wraps: the columns fit in one row.
        return !!s.direction?.startsWith("column") || (widths?.length === slots.length && widths.reduce((a, b) => a + b, 0) <= 101);
      };
      const plain = native(d, l.widths) && native(l.style.mobile, l.mobileWidths);
      if (plain && rowOnPhone && l.mobileWidths?.length === slots.length) {
        st.mobile = { ...(st.mobile ?? {}), orientation: "row", children: order.map((from, i) => ({ width: Math.round(l.mobileWidths![from]), type: "%", index: i })) };
        st.responsive = { ...(st.responsive ?? {}), children: true };
      }
      const desktopCss = plain ? "" : geometry(d, l.widths), mobileCss = plain ? "" : geometry(l.style.mobile, l.mobileWidths);
      if (desktopCss || mobileCss) {
        const css = fresh("custom", { kind: "custom", style: { desktop: {} }, children: [] }, n.id);
        styleOf(css).desktop.html = `<style>@media(min-width:768px){${desktopCss}}@media(max-width:767px){${mobileCss}}</style>`;
        n.children[0].children.push(css);
      }
    }
    return n;
  };

  const containerFromTemplate = (t: Json, l: LayoutNode) => {
    patchTemplate(t, l);
    const boxes = l.children.filter((c) => c.kind === "box");
    t.children = (t.children ?? []).map((slot: Json, i: number) => ({ ...slot, children: boxes[i] ? flat(boxes[i].children, t.id) : slot.children ?? [] }));
    if (boxes.length > t.children.length) report.warnings.push(`container ${t.id}: ${boxes.length - t.children.length} caixas aprovadas sem lugar no template`);
    return t;
  };

  const flat = (children: LayoutNode[], parent: number) => children.flatMap((c) => element(c, parent));

  /** Section/row structure inside a column: rows become containers with one box per column. */
  // ---------- reference structures ----------
  const brandColour = opts.brandColour || (() => {
    const count = new Map<string, number>();
    const walk = (n: LayoutNode) => {
      const bg = n.style.desktop.backgroundColor;
      if ((n.kind === "button" || n.kind === "buttonV2") && bg && bg !== "transparent" && !n.style.desktop.hidden) count.set(bg.slice(0, 7), (count.get(bg.slice(0, 7)) ?? 0) + 1);
      n.children.forEach(walk);
    };
    walk(layout);
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  })();
  const reviewNodes = new Set<number>(), tableNodes = new Set<number>();
  const fromLibrary = (l: LayoutNode, parent: number): { nodes: Json[]; background?: string } | null => {
    const lib = opts.library;
    if (!lib || l.kind !== "section" || !l.scope) return null;
    const image = (src: string) => imageUrl(src, "imagem da estrutura de referência");
    const reviews = lib.reviews && detectReviews(l);
    if (reviews) {
      report.library.push(`reviews: ${reviews.cards.length} cartões`);
      const node = buildReviews(lib.reviews!, reviews, image, newId, parent);
      walkConfig(node, () => report.created++);
      reviewNodes.add(node.id);
      if (reviews.cards.length <= 3) return { nodes: [node] };
      // More than three cards slide in one row, as on the approved page.
      const carousel = fresh("custom", { kind: "custom", style: { desktop: {} }, children: [] }, parent);
      styleOf(carousel).desktop.html = "<style>" + reviewsCarouselCss(".el-" + reviewsGridId(lib.reviews!, node)) + "</style>";
      return { nodes: [node, carousel] };
    }
    const table = lib.comparison && detectComparison(l);
    if (table) {
      report.library.push(`comparison-table: ${table.features.length} linhas`);
      const n = fresh("custom", { kind: "custom", style: { desktop: {} }, children: [] }, parent);
      tableNodes.add(n.id);
      styleOf(n).desktop.html = buildComparison(lib.comparison!, table, { productName: opts.productName ?? "", brandColour, image });
      return { nodes: [n], background: brandColour };
    }
    return null;
  };

  const nested = (l: LayoutNode, parent: number): Json[] => {
    const known = fromLibrary(l, parent);
    if (known) return known.nodes;
    if (l.kind === "scope") return l.children.flatMap((c) => nested(c, parent));
    if (l.kind === "section") {
      const rows = l.children.flatMap((c) => nested(c, parent));
      const bg = visibleColour(l.style.desktop.backgroundColor) || l.style.desktop.backgroundImage;
      if (!bg && !l.style.desktop.hidden && !l.style.mobile?.hidden) return rows;
      const wrap = fresh("container", l, parent);
      styleOf(wrap).desktop.orientation = "column";
      styleOf(wrap).desktop.children = slotsFor([0]);
      wrap.children = [{ ...slotsFor([0])[0], children: rows.map((r) => ({ ...r, parent: wrap.id })) }];
      return [wrap];
    }
    if (l.kind === "row") {
      const cols = l.children.filter((c) => c.kind === "column");
      const wrap = fresh("container", l, parent);
      const st = styleOf(wrap);
      const slots = slotsFor(cols.length > 1 ? (l.widths ?? []) : [0]);
      st.desktop.children = clone(slots);
      st.desktop.orientation = cols.length > 1 ? "row" : "column";
      if (cols.length > 1) phoneWidths(st, cols.length);
      wrap.children = slots.map((s, i) => ({ ...s, children: cols[i] ? flat(cols[i].children, wrap.id) : [] }));
      return [wrap];
    }
    return element(l, parent);
  };

  // ---------- page level: sections → rows → columns ----------
  const section = (l: LayoutNode): Json => {
    const t = templateNode(l);
    const n = t ?? fresh("section", l, 0);
    if (t) patchTemplate(t, l);
    if (!t) {
      const rowId = newId();
      const known = fromLibrary(l, rowId);
      if (known) {
        const r = fresh("row", { kind: "row", style: { desktop: {} }, children: [] }, n.id);
        r.id = rowId;
        styleOf(r).desktop.cols = "one";
        r.children = [{ width: 100, children: known.nodes }];
        n.children = [r];
        if (known.background) styleOf(n).desktop.backgroundColor = known.background;
        return n;
      }
    }
    // Approved library sections may sit beside rows in the same source section.
    // Filtering for rows silently discarded those siblings (Dentiva's reviews).
    // Wrap consecutive loose blocks in one-column rows, in their original order.
    const rows: LayoutNode[] = [];
    let loose: LayoutNode[] = [];
    const flush = () => {
      if (!loose.length) return;
      rows.push({ kind: "row", style: { desktop: {} }, widths: [100], children: [{ kind: "column", style: { desktop: {} }, children: loose }] });
      loose = [];
    };
    for (const child of l.children) {
      if (child.kind === "row") { flush(); rows.push(child); }
      else loose.push(child);
    }
    flush();
    n.children = rows.map((r) => row(r, n.id));
    if (!t) {
      // Row width cap of the section (native: half 600px, wide 850px, default 1170px).
      const cap = Math.max(0, ...rows.map((r) => r.style.desktop.maxWidth || r.style.desktop.width || 0));
      styleOf(n).desktop.width = cap && cap <= 620 ? "half" : cap && cap <= 870 ? "wide" : "full";
    }
    return n;
  };
  const row = (l: LayoutNode, parent: number): Json => {
    const t = templateNode(l);
    const n = t ?? fresh("row", l, parent);
    const cols = l.children.filter((c) => c.kind === "column");
    if (t) {
      patchTemplate(t, l);
      n.children = (t.children ?? []).map((col: Json, i: number) => ({ ...col, children: cols[i] ? flat(cols[i].children, n.id) : col.children ?? [] }));
    } else {
      const widths = l.widths?.length === cols.length ? l.widths : cols.map(() => 100 / cols.length);
      const total = widths.reduce((a, b) => a + b, 0) || 100;
      n.children = cols.map((c, i) => ({ width: Math.round((widths[i] / total) * 1000000) / 10000, children: flat(c.children, n.id) }));
      styleOf(n).desktop.cols = COLS[cols.length - 1] ?? "one";
      const max = l.style.desktop.maxWidth;
      if (max && ![600, 850].includes(Math.round(max)) && max < 1170) styleOf(n).desktop.maxWidth = { append: "px", placeholder: "none", number: Math.round(max) };
    }
    return n;
  };

  const sections: Json[] = [];
  // Competitor content outside a section (library components and blocks read from
  // non-Funnelish HTML) goes into a one-column section of its own, in page order;
  // dropping it lost half of the Lungs Pills sales page (2026-12-17).
  let loose: LayoutNode[] = [];
  const flush = () => {
    if (!loose.length) return;
    const column: LayoutNode = { kind: "column", style: { desktop: {} }, children: loose };
    const width = Math.max(0, ...loose.map((n) => n.style.desktop.width || 0));
    const r: LayoutNode = { kind: "row", style: { desktop: { maxWidth: width && width < 1170 ? width : 0 } }, children: [column], widths: [100] };
    // Scoped like the content it holds, so known blocks (our reviews) are recognised.
    sections.push(section({ kind: "section", scope: loose[0].scope, style: { desktop: {} }, children: [r] }));
    loose = [];
  };
  const place = (n: LayoutNode) => {
    if (n.kind === "section") { flush(); sections.push(section(n)); }
    else if (n.kind === "scope") n.children.forEach(place);
    // A block of its own (a reviews grid, a card row) gets its own section.
    else if (n.kind === "container") { flush(); loose.push(n); flush(); }
    else loose.push(n);
  };
  for (const top of layout.children) place(top);
  flush();
  joinReviews(sections, reviewNodes, tableNodes);
  const bundles = opts.storeOffers?.bundles.length && opts.library?.bundles ? opts.storeOffers : undefined;
  if (bundles) {
    const holder = fresh("container", { kind: "container", style: { desktop: {} }, children: [] }, 0);
    const code = fresh("custom", { kind: "custom", style: { desktop: {} }, children: [] }, holder.id);
    styleOf(code).desktop.html = buildStoreBundles(opts.library!.bundles!, bundles, { brandColour, image: (src) => imageUrl(src, "fotografia da bundle"), pageText: layoutText(layout) });
    // The page finds the target of a click by its id, and only a CSS ID gives an element one.
    state(holder).data = { ...(state(holder).data ?? {}), cssId: STORE_BUNDLES_ID };
    styleOf(holder).desktop.orientation = "column";
    styleOf(holder).desktop.children = slotsFor([0]);
    styleOf(holder).desktop.margin = { top: 30, right: 0, bottom: 30, left: 0 };
    holder.children = [{ ...slotsFor([0])[0], children: [code] }];
    placeStoreBundles(sections, holder, reviewNodes, () => section({ kind: "section", scope: "store", style: { desktop: {} }, children: [{ kind: "row", scope: "store", style: { desktop: {} }, widths: [100], children: [{ kind: "column", scope: "store", style: { desktop: {} }, children: [] }] }] }));
    report.library.push(`shopify-bundles: ${bundles.bundles.length} bundles`);
  }
  if (opts.pageScript) {
    const holder = [...sections].reverse().find((s) => s.children?.[0]?.children?.length);
    const column = holder?.children[0].children[holder.children[0].children.length - 1];
    if (column) {
      const code = fresh("custom", { kind: "custom", style: { desktop: {} }, children: [] }, holder.children[0].id);
      styleOf(code).desktop.html = opts.pageScript;
      (column.children ??= []).push(code);
    } else report.warnings.push("script da data do dia sem lugar na página");
  }

  // Source substitutions can leave a chain of empty containers, or even a
  // complete row/section with nothing in it. Keep native template nodes,
  // explicit spacers, imagery and intentional empty columns in occupied rows.
  const pruneEmpty = (nodes: Json[]): Json[] => nodes.filter(n => {
    if (Array.isArray(n.children)) n.children = pruneEmpty(n.children);
    if (!created.has(n.id) || !["section", "row", "container"].includes(n.type)) return true;
    const hasContent = n.children?.some((child: Json) => child.id !== undefined || child.children?.length);
    const styles = styleOf(n);
    if (hasContent || [styles.desktop, styles.tablet, styles.mobile].some(s => s?.backgroundImage)) return true;
    report.created--;
    return false;
  });
  const config: NativeConfig = { ...work, editor: { ...work.editor, content: { ...work.editor.content, children: pruneEmpty(sections) } } };
  if (bundles) {
    ctasTo(config.editor.content, "#" + STORE_BUNDLES_ID);
    loadBeforeScroll(config.editor.content);
  } else keepStoreOffers(target.editor.content, config.editor.content);
  loadedFonts(config.editor.content, created, reviewNodes);
  tintStickyBars(config.editor.content, brandColour);
  themeNatives(config.editor.content, brandColour, opts.page);
  advertorialTitleGutters(config.editor.content, opts.page);
  phoneGutter(config.editor.content, created);
  const present = new Set<string>();
  walkConfig(config.editor.content, (n) => n.id !== undefined && present.add(String(n.id)));
  for (const id of original.keys()) if (!present.has(id)) report.removed.push(+id);
  return { config: clone(config), report };
}

const clicksOf = (n: Json): Json[] => n.parent_states?.default?.states?.default?.interaction?.onClick ?? [];
/** Rows of a page whose buttons open the store's cart (the Shopify variant's bundles). */
export function storeOfferRows(content: Json): Json[] {
  return (content.children ?? []).flatMap((s: Json) => s?.children ?? []).filter((row: Json) => {
    let found = false;
    walkConfig(row, (n) => { if (clicksOf(n).some((c) => c.action === "goto-url" && /\/cart\//i.test(c.url ?? ""))) found = true; });
    return found;
  });
}

/** The Shopify variant of the sales page sells on the page itself: its CTAs scroll to a row of
 *  bundles whose buttons open the store's cart. The approved page follows the Stripe variant and
 *  has no such row, so the conversion dropped it and left the CTAs pointing at nothing (or at the
 *  Stripe checkout). The row goes back as it is, above the contact block, and every "next step"
 *  goes to it. Pages without cart buttons are not touched. */
export function keepStoreOffers(template: Json, content: Json) {
  const rows = storeOfferRows(template);
  if (!rows.length) return;
  const home = template.children.find((s: Json) => s?.children?.includes(rows[0]));
  const sections: Json[] = content.children;
  const present = new Set<string>();
  walkConfig(content, (n) => { if (n.id !== undefined) present.add(String(n.id)); });
  const missing = clone(rows.filter((r: Json) => !present.has(String(r.id))));
  if (missing.length) {
    const kept = sections.find((s) => s.id === home.id);
    if (kept) kept.children = [...missing, ...(kept.children ?? [])];
    else {
      const after = new Set(template.children.slice(template.children.indexOf(home) + 1).map((s: Json) => s.id));
      const at = sections.findIndex((s) => after.has(s.id));
      sections.splice(at < 0 ? sections.length : at, 0, { ...clone(home), children: missing });
    }
  }
  ctasTo(content, "#" + rows[0].id);
}

/** Every buy button, and every link to the bundles row it had before, scrolls to `element`. */
function ctasTo(content: Json, element: string) {
  walkConfig(content, (n) => {
    for (const c of clicksOf(n)) if (c.action === "next-step" || c.action === "goto-element" && /^#(\d+|bundles)$/.test(c.element ?? "")) Object.assign(c, { action: "goto-element", element, url: "", target: "" });
  });
}

/** A lazy image without a height takes no room until it loads. Loading while the page scrolls to the
 *  bundles, it pushed them 1462px below the screen (Towella on the phone, 2026-12-26). */
function loadBeforeScroll(content: Json) {
  walkConfig(content, (n) => {
    if (n.type !== "image") return;
    const desktop = styleOf(n).desktop;
    if (desktop && !desktop.size?.height) desktop.lazyload = { ...(desktop.lazyload ?? {}), booleanValue: false };
  });
}

export const STORE_BUNDLES_ID = "bundles";
const MARKET_LOGOS = /exec-3eb13012/;
const lastColumn = (section: Json): Json | null => {
  const row = section?.children?.at(-1);
  return row?.type === "row" && row.children?.length === 1 ? row.children[0] : null;
};
const holds = (column: Json | null, ids: Set<number>) => !!column?.children?.some((n: Json) => ids.has(n.id));

/** The comments go in the row above them, as the user placed them (Towella, 2026-12-25), when that
 *  row is one column of the page's own text; a comparison table keeps its section to itself. */
function joinReviews(sections: Json[], reviews: Set<number>, tables: Set<number>) {
  const i = sections.findIndex((s) => holds(lastColumn(s), reviews));
  const above = lastColumn(sections[i - 1]);
  if (i < 1 || !above?.children?.length || holds(above, tables) || styleOf(sections[i - 1]).desktop?.sticky?.enabled || sections[i].children.length !== 1) return;
  const parent = sections[i - 1].children.at(-1).id;
  above.children.push(...lastColumn(sections[i])!.children.map((n: Json) => ({ ...n, parent })));
  sections.splice(i, 1);
}

/** The bundles follow the comments. Without comments: a section of their own above the contacts. */
function placeStoreBundles(sections: Json[], holder: Json, reviews: Set<number>, empty: () => Json) {
  for (const s of sections) {
    const column = lastColumn(s);
    if (!holds(column, reviews)) continue;
    holder.parent = s.children.at(-1).id;
    column!.children.push(holder);
    return;
  }
  const s = empty();
  holder.parent = s.children[0].id;
  s.children[0].children[0].children = [holder];
  const footer = sections.findIndex((x) => JSON.stringify(x).includes("mailto:") || /@[\w-]+\.\w+/.test(textOf(JSON.stringify(x))));
  sections.splice(footer < 0 ? sections.length : footer, 0, s);
}

/** Fonts the funnel pages load. Any other family fell back to Times (the FAQ and the comments
 *  title on Towella, 2026-12-25); those texts take Poppins, the funnel's font. */
const LOADED_FONTS = /^(poppins|montserrat|outfit|roboto|)$/i;
function loadedFonts(content: Json, created: Set<number>, reviews: Set<number>) {
  const visit = (n: Json, own: boolean) => {
    own ||= created.has(n.id) || reviews.has(n.id);
    const st = own ? n.parent_states?.default?.states?.default?.style : undefined;
    for (const view of ["desktop", "tablet", "mobile"]) {
      const font = st?.[view]?.font;
      if (font?.fontFamily && !LOADED_FONTS.test(font.fontFamily)) font.fontFamily = "Poppins";
    }
    if (own && typeof n.content === "string")
      n.content = n.content.replace(/font-family:\s*([^;"]+)/gi, (all: string, family: string) => LOADED_FONTS.test(family.split(",")[0].replace(/['"]|&quot;/g, "").trim()) ? all : "font-family: Poppins");
    for (const c of n.children ?? []) if (c && typeof c === "object") visit(c, own);
  };
  visit(content, false);
}

/** Library components of the approved page that the conversion did not rebuild as such. */
export function lostComponents(layout: LayoutNode, built: string[]) {
  let tables = 0;
  const walk = (n: LayoutNode) => { if (n.comparison && !n.sample) tables++; n.children.forEach(walk); };
  walk(layout);
  return tables > built.filter((b) => b.startsWith("comparison-table")).length ? ["comparison-table"] : [];
}

const layoutText = (n: LayoutNode): string => n.sample ? "" : [n.kind === "custom" ? textOf(n.html ?? "") : n.text ?? "", ...n.children.map(layoutText)].join(" ");

/** `code` with the texts of `approved`, one by one, when both have the same pieces of text. */
export function replaceTexts(code: string, approved: string): string | null {
  const TOKENS = /(<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<!--[\s\S]*?-->|<[^>]+>)/gi;
  const own = code.split(TOKENS), other = approved.split(TOKENS).filter((t, i) => i % 2 === 0 && t.trim());
  const at = own.flatMap((t, i) => (i % 2 === 0 && t.trim() ? [i] : []));
  if (!at.length || at.length !== other.length) return null;
  at.forEach((i, k) => { if (own[i].trim() !== other[k].trim()) own[i] = own[i].replace(/\S[\s\S]*\S|\S/, () => other[k].trim()); });
  return own.join("");
}

/** src="…" / url(…) pointing at an approved local asset inside HTML. */
const ASSET_IN_HTML = /(?:src|href)=["']([^"']*\/translation\/assets\/[a-f0-9]{24})["']|url\(["']?([^"')]*\/translation\/assets\/[a-f0-9]{24})/g;

export function textOf(html: string) {
  return html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim();
}

/** Desktop and phone versions of pinned custom code in one block, switched at the editor's breakpoint. */
export function byViewport(desktop: string, mobile: string) {
  return "<style>.fl-view-m{display:none}@media (max-width: 767px){.fl-view-d{display:none!important}.fl-view-m{display:block}}</style>"
    + '<div class="fl-view-d">' + desktop + '</div><div class="fl-view-m">' + mobile + "</div>";
}

export function sanitizeCustom(html: string) {
  return responsiveInline(html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<(iframe|object|embed)[\s\S]*?(<\/\1>|\/?>)/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, ""));
}

/** Inline styles in custom code are the desktop's computed values. Two of them
 *  break phones (safe-scissor advertorial, 2026-12-16): a full-bleed trick
 *  (margin-left: calc(50% - 50vw)) frozen as "-281.25px", which pushed the
 *  article off-screen, and fixed container widths (896px). Negative side
 *  margins become 0, centring margins frozen as equal pixels become auto again
 *  wide fixed widths become a max-width, and pinned media keep their aspect ratio. */
export function responsiveInline(html: string) {
  const side = (v: string) => (/^-\d/.test(v.trim()) && /px$/.test(v.trim()) ? "0px" : v);
  return html.replace(/\sstyle="([^"]*)"/gi, (_all, css: string) => {
    const out = css
      .replace(/(^|;)\s*margin\s*:\s*([^;]+)/gi, (_m, lead: string, value: string) => {
        const parts = value.trim().split(/\s+/);
        if (parts.length === 4) { parts[1] = side(parts[1]); parts[3] = side(parts[3]); }
        else if (parts.length === 2 || parts.length === 3) parts[1] = side(parts[1]);
        // "margin: 0 auto" is frozen as equal pixel sides: centre it again.
        const [l, r] = parts.length === 4 ? [parts[3], parts[1]] : parts.length >= 2 ? [parts[1], parts[1]] : ["", ""];
        if (l === r && /^\d+(\.\d+)?px$/.test(l) && parseFloat(l) > 40) {
          if (parts.length === 4) parts[1] = parts[3] = "auto"; else parts[1] = "auto";
        }
        return `${lead}margin:${parts.join(" ")}`;
      })
      .replace(/(^|;)\s*margin-(left|right)\s*:\s*([^;]+)/gi, (_m, lead: string, s: string, value: string) => `${lead}margin-${s}:${side(value)}`)
      .replace(/(^|;)\s*width\s*:\s*(\d+(?:\.\d+)?)px/gi, (m, lead: string, n: string) =>
        Number(n) >= 600 ? `${lead}width:100%;max-width:${n}px` : m);
    // Pinned media boxes (width + height in px) keep their shape when a phone
    // narrows them, instead of stretching to the desktop height.
    const w = css.match(/(?:^|;)\s*width\s*:\s*(\d+(?:\.\d+)?)px/i), h = out.match(/(?:^|;)\s*height\s*:\s*(\d+(?:\.\d+)?)px/i);
    const sized = w && h && Number(w[1]) > 0 && Number(h[1]) > 0
      ? out.replace(/((?:^|;)\s*)height\s*:\s*\d+(?:\.\d+)?px/i, `$1height:auto;aspect-ratio:${w[1]} / ${h[1]};max-width:100%`)
      : out;
    return ` style="${sized}"`;
  });
}

/** Every image source the converted page needs, for upload before conversion. */
export function layoutImages(layout: LayoutNode) {
  const out = new Set<string>();
  const walk = (n: LayoutNode) => {
    if (n.img?.src) out.add(n.img.src);
    for (const s of n.slides ?? []) out.add(s);
    if (n.style.desktop.backgroundImage) out.add(n.style.desktop.backgroundImage);
    for (const m of ((n.html ?? "") + (n.mobileHtml ?? "")).matchAll(ASSET_IN_HTML)) out.add(m[1] ?? m[2]);
    n.children.forEach(walk);
  };
  walk(layout);
  return [...out];
}

/** Plain text of every text component, in order: used to compare the approved page with what Funnelish renders. */
export function configTexts(config: NativeConfig) {
  const out: string[] = [];
  walkConfig(config.editor.content, (n) => {
    const st = n.parent_states?.default?.states?.default?.style?.desktop;
    if ((n.type === "paragraph" || n.type === "headline" || n.type === "buttonV2") && typeof n.content === "string") out.push(textOf(n.content));
    if (n.type === "button" && st?.content) out.push(textOf(st.content));
  });
  return out.filter(Boolean);
}
