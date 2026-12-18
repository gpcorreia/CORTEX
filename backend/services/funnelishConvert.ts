// Section 5: turns the approved layout of a page (funnelishLayout.ts) into the native
// Funnelish editor config, starting from the duplicated page's own config.
// Pure functions only: no network, no browser. The editor later renders the html from
// this same config when it saves, so html and config come from one composition.
import { readFileSync } from "node:fs";
import type { LayoutNode, LayoutStyle, Box4 } from "./funnelishLayout.js";
import { buildComparison, buildReviews, detectComparison, detectReviews, reviewsGridId, type Library } from "./funnelishLibrary.js";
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
    if (m.textAlign && m.textAlign !== d.textAlign) f.textAlign = m.textAlign === "start" ? "left" : m.textAlign;
    if (m.color && m.color !== d.color) f.color = m.color;
    out.font = f;
    if (m.lineHeight && m.lineHeight !== d.lineHeight) out.lineHeight = { append: "x", placeholder: "normal", number: m.lineHeight, min: 0 };
  }
  if (!sameBox(d.padding, m.padding) && m.padding) out.padding = box(m.padding);
  if (!sameBox(d.margin, m.margin) && m.margin) out.margin = box(m.margin);
  if (kind === "container" && m.direction && m.direction !== d.direction) out.orientation = m.direction.startsWith("column") ? "column" : "row";
  return out;
}

/** On phones, content never touches the screen edge: in a row without its own 10px side
 *  padding, every block placed from the approved page keeps at least 10px on each side
 *  (Lungs Pills advertorial, 2026-12-18: the competitor's text sat at x=0 in the template's
 *  article column). Template blocks keep their own spacing. */
export function phoneGutter(content: Json, created: Set<number>) {
  const side = (b: Json, k: "left" | "right") => (typeof b?.[k] === "number" ? b[k] : 0);
  const padOf = (n: Json) => { const st = styleOf(n); return st.mobile?.padding ?? st.desktop?.padding; };
  // Template rows/containers/boxes add their own side padding; the first approved blocks
  // reached under them get whatever is missing to reach the gutter.
  const descend = (n: Json, left: number, right: number) => {
    for (const slot of n.children ?? []) {
      if (!slot || typeof slot !== "object") continue;
      if (!slot.type) { descend(slot, left + side(slot.padding, "left"), right + side(slot.padding, "right")); continue; }
      // Rows are structure, never a block: always look inside them.
      if (slot.type === "row") { const p = padOf(slot); descend(slot, left + side(p, "left"), right + side(p, "right")); continue; }
      if (created.has(slot.id)) {
        const st = styleOf(slot), m = st.mobile?.margin ?? st.desktop?.margin;
        if (!m && !("margin" in (st.desktop ?? {}))) continue;
        const l = Math.max(side(m, "left"), MOBILE_GUTTER - left), r = Math.max(side(m, "right"), MOBILE_GUTTER - right);
        if (l !== side(m, "left") || r !== side(m, "right")) st.mobile = { ...(st.mobile ?? {}), margin: { top: m?.top ?? 0, right: r, bottom: m?.bottom ?? 0, left: l } };
        continue;
      }
      if (slot.type === "container") { const p = padOf(slot); descend(slot, left + side(p, "left"), right + side(p, "right")); }
    }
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
      const url = imageUrl(l.img.src, "imagem " + n.id);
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
    if (n.type === "imageSlider" && l.slides?.length) {
      const slides = n.content?.slides ?? [];
      l.slides.forEach((src, i) => {
        const url = imageUrl(src, "slide " + n.id);
        if (!url) return;
        if (slides[i]) {
          if (slides[i].img !== url) (slides[i].img = url), (changed = true);
        } else {
          slides.push({ id: Date.now() + i, selected: true, headline: "", subHeadline: "", img: url });
          changed = true;
        }
      });
      if (slides.length > l.slides.length) {
        slides.length = l.slides.length;
        changed = true;
      }
      n.content = { ...(n.content ?? {}), slides };
    }
    if (n.type === "custom" && l.html !== undefined && typeof st.desktop.html === "string") {
      // Custom code is kept: only its text is the approved copy (e.g. a stock bar label).
      // Digits are left out: counters and progress bars animate at runtime.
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
    st.desktop.image = imageUrl(l.img?.src ?? "", "imagem nova");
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
        n.content = { slides: (l.slides ?? []).map((s, i) => ({ id: Date.now() + i, selected: true, headline: "", subHeadline: "", img: imageUrl(s, "slide novo") })).filter((s) => s.img) };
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
  // (mobile.children[].index) with these, and without it kept the desktop 48% on phones
  // (Zenvia sales page, 2026-12-18: the text squeezed into a 165px column in the editor).
  const slotsFor = (widths: number[]) =>
    widths.map((w, i) => ({ width: widths.length === 1 || !w ? "" : String(Math.round(w)), type: "%", ...(i === 0 ? { content: "1" } : { name: "", value: 30 }), index: i }));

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
    if (st.mobile?.orientation === "column" && slots.length > 1) st.mobile.children = slots.map((_, i) => ({ width: 100, type: "%", index: i }));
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
  const fromLibrary = (l: LayoutNode, parent: number): { nodes: Json[]; background?: string } | null => {
    const lib = opts.library;
    if (!lib || l.kind !== "section" || !l.scope) return null;
    const image = (src: string) => imageUrl(src, "imagem da estrutura de referência");
    const reviews = lib.reviews && detectReviews(l);
    if (reviews) {
      report.library.push(`reviews: ${reviews.cards.length} cartões`);
      const node = buildReviews(lib.reviews!, reviews, image, newId, parent);
      walkConfig(node, () => report.created++);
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
      if (cols.length > 1) st.mobile = { ...(st.mobile ?? {}), orientation: "column", children: cols.map((_, i) => ({ width: 100, type: "%", index: i })) };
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
    let rows = l.children.filter((c) => c.kind === "row");
    // A section read from competitor HTML may hold blocks without a row: one column.
    if (!t && !rows.length && l.children.length)
      rows = [{ kind: "row", style: { desktop: {} }, widths: [100], children: [{ kind: "column", style: { desktop: {} }, children: l.children }] }];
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

  const config: NativeConfig = { ...work, editor: { ...work.editor, content: { ...work.editor.content, children: sections } } };
  tintStickyBars(config.editor.content, brandColour);
  phoneGutter(config.editor.content, created);
  const present = new Set<string>();
  walkConfig(config.editor.content, (n) => n.id !== undefined && present.add(String(n.id)));
  for (const id of original.keys()) if (!present.has(id)) report.removed.push(+id);
  return { config: clone(config), report };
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
