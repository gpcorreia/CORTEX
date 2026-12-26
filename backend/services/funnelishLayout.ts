// Section 5: reads an approved page (Funnelish-rendered markup) in a real browser and
// returns a typed layout tree with content and computed styles for desktop and mobile.
// The tree is pure data, so the conversion to the native editor config can be tested
// without a browser (see funnelishConvert.ts).
import type { Page } from "playwright";

export type LayoutKind =
  | "root" | "scope" | "section" | "row" | "column" | "container" | "box"
  | "headline" | "paragraph" | "image" | "button" | "buttonV2" | "spacer" | "custom"
  | "faq" | "imageSlider" | "native" | "unknown";

export interface Box4 { top: number; right: number; bottom: number; left: number }
export interface LayoutStyle {
  display?: string;
  hidden?: boolean;
  width?: number;
  height?: number;
  parentWidth?: number;
  /** Rendered width of the <img> itself (images only). */
  imgWidth?: number;
  /** Width of the slot (container box / row column) the element sits in. */
  slotWidth?: number;
  maxWidth?: number;
  shadow?: { x: number; y: number; blur: number; spread: number; color: string; inset: boolean } | null;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  fontStyle?: string;
  color?: string;
  lineHeight?: number;
  letterSpacing?: number;
  textAlign?: string;
  padding?: Box4;
  margin?: Box4;
  backgroundColor?: string;
  backgroundImage?: string;
  borderWidth?: number;
  borderColor?: string;
  borderStyle?: string;
  /** Only some sides have the border (absent: all four). */
  borderSides?: { top: boolean; right: boolean; bottom: boolean; left: boolean };
  textTransform?: string;
  /** Space between the children of a flex/grid block (a native container has no gap). */
  columnGap?: number;
  rowGap?: number;
  radius?: number;
  direction?: string;
  gridColumns?: number;
  overflowX?: string;
  flexWrap?: string;
  alignItems?: string;
  justifyContent?: string;
}
export interface LayoutNode {
  kind: LayoutKind;
  eid?: string;
  /** Inside a [data-composition-scope] region: content composed from the competitor. */
  scope?: string;
  /** Template sample hidden by the composition (data-hidden-template-sample). */
  sample?: boolean;
  html?: string;
  /** Custom code as approved on phones (pinned at 390px); html is the desktop one. */
  mobileHtml?: string;
  text?: string;
  img?: { src: string; alt: string; width: number; height: number; naturalWidth?: number; naturalHeight?: number; fit?: string };
  href?: string;
  originalHref?: string;
  title?: string;
  /** Button sub-headline as approved ("" when none is shown). */
  subtitle?: string;
  /** Our comparison table, read by its own classes (it carries data-library-adapted). */
  comparison?: { title: string; subtitle: string | null; otherName: string; productName: string; productImage: string | null; features: string[] };
  /** FAQ shown open. */
  open?: boolean;
  slides?: string[];
  /** The approved composition explicitly selected this as the primary product image. */
  requiredProductImage?: boolean;
  /** Visual order of a container's boxes when it differs from the DOM order. */
  visualOrder?: number[];
  /** Same flex/grid block on desktop and mobile: its text block ids and image sources. */
  sig?: string;
  /** Column / box widths in percent, for rows and containers. */
  widths?: number[];
  mobileWidths?: number[];
  style: { desktop: LayoutStyle; mobile?: LayoutStyle };
  children: LayoutNode[];
}

// Runs in the page. Plain JS string: tsx helpers (__name) are not available there.
export const EXTRACT_LAYOUT = String.raw`(rootSelector, desktopContainers) => {
  // On the phone pass, the flex/grid blocks read as containers on desktop (by signature):
  // the same decision on both trees, or the mobile styles land on the wrong blocks.
  const known = Array.isArray(desktopContainers) ? new Set(desktopContainers) : null;
  const root = document.querySelector(rootSelector);
  if (!root) return null;
  const px = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
  const hex = (c) => {
    const m = String(c || "").match(/rgba?\(([^)]+)\)/); if (!m) return c || "";
    const [r, g, b, a = "1"] = m[1].split(/[ ,/]+/).filter(Boolean);
    const h = (n) => Math.round(+n).toString(16).padStart(2, "0");
    const alpha = parseFloat(a);
    if (alpha === 0) return "transparent";
    return "#" + h(r) + h(g) + h(b) + (alpha < 1 ? h(alpha * 255) : "");
  };
  const box = (cs, p) => ({ top: px(cs[p + "Top"]), right: px(cs[p + "Right"]), bottom: px(cs[p + "Bottom"]), left: px(cs[p + "Left"]) });
  const family = (f) => String(f || "").split(",")[0].replace(/["']/g, "").replace(/^source-font-[a-f0-9]+-/, "").replace(/^library-font-[a-f0-9]+-/, "").trim();
  const hiddenWithin = (el) => { for (let e = el; e && e !== root.parentElement; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden") return true; } return false; };
  const shadowOf = (v) => {
    if (!v || v === "none") return null;
    const first = v.split(/,(?![^(]*\))/)[0];
    const color = (first.match(/rgba?\([^)]+\)|#[0-9a-f]+/i) || ["#00000020"])[0];
    const nums = first.replace(color, "").match(/-?[\d.]+px/g) || [];
    const [x = 0, y = 0, blur = 0, spread = 0] = nums.map(px);
    return { x, y, blur, spread, color: hex(color), inset: /inset/.test(first) };
  };
  // Approved look of code blocks without their stylesheet: computed styles pinned inline.
  const PINNED = ["display", "flex-direction", "flex-wrap", "align-items", "justify-content", "gap", "font-family", "font-size", "font-weight", "font-style", "line-height", "color", "background-color", "background-image", "background-size", "background-position", "background-repeat", "padding", "margin", "border-top", "border-right", "border-bottom", "border-left", "border-radius", "text-align", "text-decoration", "letter-spacing", "box-shadow", "max-width", "object-fit", "object-position", "overflow-x", "white-space"];
  // Logo marquees (Liftique, 2026-12-20): without overflow:hidden the doubled
  // strip of press logos was 1212px wide and the whole phone page scrolled sideways.
  const keyframesText = (names) => {
    let out = "";
    // Composed pages wrap the competitor CSS in @scope/@media: look inside them too.
    const walk = (rules) => { for (const r of [...(rules || [])]) { if (r.type === 7 && names.has(r.name)) { out += r.cssText; names.delete(r.name); } else if (r.cssRules) walk(r.cssRules); } };
    for (const sheet of [...document.styleSheets]) { let rules; try { rules = sheet.cssRules; } catch { continue; } walk(rules); }
    return out;
  };
  const pinStyles = (el, preserveTable = false) => {
    const keyframes = new Set();
    const c = el.cloneNode(true);
    const originals = [el, ...el.querySelectorAll("*")], copies = [c, ...c.querySelectorAll("*")];
    copies.forEach((e, i) => {
      const o = originals[i]; if (!o || (!preserveTable && i === 0)) return;
      const cs = getComputedStyle(o);
      const parts = PINNED.map((p) => { let v = cs.getPropertyValue(p); if (p === "font-family") v = family(v); if (p === "background-image") v = v.replace(location.origin, ""); return v && v !== "none" && v !== "normal" && v !== "visible" && v !== "0px" && v !== "rgba(0, 0, 0, 0)" ? p + ":" + v : ""; }).filter(Boolean);
      // overflow-y computes to auto beside a hidden x: only a real clip is kept (no inner scrollbars).
      if (/^(hidden|clip)$/.test(cs.overflowY)) parts.push("overflow-y:" + cs.overflowY);
      // Endless animations (marquees, pulses) keep running: their @keyframes go along.
      if (cs.animationName && cs.animationName !== "none" && !/,/.test(cs.animationName) && cs.animationIterationCount === "infinite") {
        parts.push("animation:" + [cs.animationName, cs.animationDuration, cs.animationTimingFunction, cs.animationDelay, "infinite", cs.animationDirection].join(" "));
        keyframes.add(cs.animationName);
      }
      if ((!o.children.length && !(o.textContent || "").trim()) || /^(img|svg)$/.test(o.localName)) parts.push("width:" + cs.width, "height:" + cs.height);
      if (cs.display === "none") parts.push("display:none");
      // Grid tracks were lost (only "display:grid" was pinned), so side-by-side
      // cards stacked on desktop (safe-scissor advertorial, 2026-12-16). Keep the
      // desktop proportions as fr and stack them on phones (rule below).
      if (/grid/.test(cs.display)) {
        const tracks = cs.gridTemplateColumns.split(/\s+(?![^(]*\))/).filter((t) => /px$/.test(t));
        if (tracks.length > 1) {
          parts.push("grid-template-columns:" + tracks.map((t) => "minmax(0," + Math.max(1, Math.round(px(t))) + "fr)").join(" "));
          if (!preserveTable) e.classList.add("fl-stack");
        }
      }
      // Named areas place the cells (safe-scissor advertorial, 2026-12-16: "media head" /
      // "media body"); without them the text fell under the photo and the page grew 45%.
      if (/grid/.test(cs.display) && cs.gridTemplateAreas && cs.gridTemplateAreas !== "none") parts.push("grid-template-areas:" + cs.gridTemplateAreas);
      const parentCs = o.parentElement ? getComputedStyle(o.parentElement) : null;
      if (parentCs && /grid/.test(parentCs.display)) for (const g of ["grid-row", "grid-column"]) { const v = cs.getPropertyValue(g); if (v && !/^auto( \/ auto)?$/.test(v)) parts.push(g + ":" + v); }
      e.setAttribute("style", parts.join(";"));
    });
    const frames = keyframes.size ? keyframesText(keyframes) : "";
    let markup = clean(c);
    if (preserveTable) {
      c.innerHTML = markup;
      for (const attr of [...c.attributes]) if (!/^(style|role|aria-[\w-]+)$/.test(attr.name)) c.removeAttribute(attr.name);
      markup = c.outerHTML;
    }
    const out = (frames ? "<style>" + frames + "</style>" : "") + markup;
    return /fl-stack/.test(out) ? "<style>@media (max-width: 767px){.fl-stack{grid-template-columns:minmax(0,1fr)!important;grid-template-areas:none!important}.fl-stack>*{grid-row:auto!important;grid-column:auto!important}}</style>" + out : out;
  };
  const style = (el, text) => {
    if (!el) return {};
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    const parent = el.parentElement ? el.parentElement.getBoundingClientRect().width : 0;
    const out = {
      display: cs.display, hidden: hiddenWithin(el), width: Math.round(r.width), height: Math.round(r.height), parentWidth: Math.round(parent),
      padding: box(cs, "padding"), margin: box(cs, "margin"),
      backgroundColor: hex(cs.backgroundColor),
      backgroundImage: ((cs.backgroundImage.match(/url\(["']?([^"')]+)/) || [])[1] || "").replace(location.origin, ""),
      ...borderOf(el, cs),
      radius: px(cs.borderTopLeftRadius),
      // A grid with one track is a column (the competitor's stat cards stack on phones).
      direction: /grid/.test(cs.display) ? (cs.gridTemplateColumns.split(/\s+(?![^(]*\))/).filter(Boolean).length > 1 ? "row" : "column") : cs.flexDirection,
      gridColumns: /grid/.test(cs.display) ? cs.gridTemplateColumns.split(/\s+(?![^(]*\))/).filter(Boolean).length : 0,
      overflowX: cs.overflowX,
      flexWrap: cs.flexWrap,
      columnGap: /flex|grid/.test(cs.display) ? px(cs.columnGap) : 0, rowGap: /flex|grid/.test(cs.display) ? px(cs.rowGap) : 0, alignItems: cs.alignItems, justifyContent: cs.justifyContent,
      textAlign: cs.textAlign,
      slotWidth: Math.round((el.parentElement && el.parentElement.closest(".container-box,.row-column,.section_row") || el.parentElement || el).getBoundingClientRect().width),
      maxWidth: cs.maxWidth.endsWith("px") ? px(cs.maxWidth) : 0,
      shadow: shadowOf(cs.boxShadow),
    };
    const t = text || el;
    const ts = getComputedStyle(t);
    Object.assign(out, {
      fontFamily: family(ts.fontFamily), fontSize: px(ts.fontSize), fontWeight: +ts.fontWeight || 400, fontStyle: ts.fontStyle,
      color: hex(ts.color), lineHeight: ts.lineHeight === "normal" ? 0 : Math.round(px(ts.lineHeight) / Math.max(1, px(ts.fontSize)) * 100) / 100,
      letterSpacing: ts.letterSpacing === "normal" ? 0 : px(ts.letterSpacing), textAlign: ts.textAlign,
      textTransform: ts.textTransform !== "none" ? ts.textTransform : undefined,
    });
    // A decorative line drawn by ::after/::before (the competitor's blue rule under its
    // titles) becomes a bottom/top border with the line's own spacing.
    if (out.line) {
      const { side, gapIn, gapOut } = out.line;
      out.padding[side] += gapIn;
      out.margin[side] += gapOut;
      delete out.line;
    }
    return out;
  };
  // Borders side by side: the competitor's accent cards have only a left border, and
  // reading the top one alone dropped it (Lungs Pills advertorial, 2026-12-18).
  const borderOf = (el, cs) => {
    const sides = {}, found = [];
    for (const s of ["Top", "Right", "Bottom", "Left"]) {
      const w = px(cs["border" + s + "Width"]), st = cs["border" + s + "Style"], c = hex(cs["border" + s + "Color"]);
      const on = w > 0 && st !== "none" && st !== "hidden" && c !== "transparent";
      sides[s.toLowerCase()] = on;
      if (on) found.push({ w, st, c });
    }
    if (found.length) {
      const main = found.sort((a, b) => b.w - a.w)[0];
      return { borderWidth: main.w, borderColor: main.c, borderStyle: main.st, borderSides: found.length === 4 ? undefined : sides };
    }
    for (const [pseudo, side] of [["::after", "bottom"], ["::before", "top"]]) {
      const ps = getComputedStyle(el, pseudo);
      if (ps.content === "none" || ps.content === "normal" || !/^(block|flex)$/.test(ps.display) || !/^(static|relative)$/.test(ps.position)) continue;
      const h = px(ps.height), c = hex(ps.backgroundColor);
      if (h <= 0 || h > 8 || c === "transparent" || px(ps.width) < el.getBoundingClientRect().width * 0.6) continue;
      const m = box(ps, "margin");
      return {
        borderWidth: h, borderColor: c, borderStyle: "solid",
        borderSides: { top: side === "top", right: false, bottom: side === "bottom", left: false },
        line: { side, gapIn: side === "bottom" ? m.top : m.bottom, gapOut: side === "bottom" ? m.bottom : m.top },
      };
    }
    return { borderWidth: 0, borderColor: hex(cs.borderTopColor), borderStyle: cs.borderTopStyle };
  };
  // Copy of the element's inner HTML as the approved page shows it: inline text styles are
  // pinned to the computed values (the approved CSS may have overridden them), bold tags
  // that do not render bold are unwrapped, and runtime/tracking attributes are dropped.
  const clean = (el) => {
    const c = el.cloneNode(true);
    const originals = [el, ...el.querySelectorAll("*")], copies = [c, ...c.querySelectorAll("*")];
    const unwrap = [];
    copies.forEach((e, i) => {
      const o = originals[i];
      const icon = /(^|\s)ri-/.test(e.getAttribute("class") || "");
      if (icon) { e.replaceChildren(); for (const a of [...e.attributes]) if (!/^(class|data-src|data-type)$/.test(a.name)) e.removeAttribute(a.name); return; }
      for (const a of [...e.attributes]) if (/^data-|^x-|^@|^on/i.test(a.name) || a.name === "class" && /^(paragraph-inner|headline-inner)$/.test(a.value)) e.removeAttribute(a.name);
      if (i === 0 || !o || !o.isConnected) return;
      const cs = getComputedStyle(o);
      if (/^(STRONG|B)$/.test(e.tagName) && (+cs.fontWeight || 400) < 600) { unwrap.push(e); return; }
      if (/^(EM|I)$/.test(e.tagName) && cs.fontStyle !== "italic") { unwrap.push(e); return; }
      if (e.hasAttribute("style")) {
        const st = e.style;
        if (st.fontFamily) st.fontFamily = family(cs.fontFamily);
        if (st.fontSize) st.fontSize = cs.fontSize;
        if (st.lineHeight) st.lineHeight = cs.lineHeight === "normal" ? "normal" : (px(cs.lineHeight) / Math.max(1, px(cs.fontSize))).toFixed(2);
        if (st.fontWeight) st.fontWeight = cs.fontWeight;
        if (st.color) st.color = hex(cs.color);
      }
    });
    for (const e of unwrap) e.replaceWith(...e.childNodes);
    for (const s of c.querySelectorAll("script,noscript,iframe")) s.remove();
    return c.innerHTML.trim();
  };
  const link = (el) => { const a = el.closest("a") || el.querySelector("a"); return a ? { href: a.getAttribute("href") || "", originalHref: a.getAttribute("data-original-href") || a.getAttribute("href") || "" } : {}; };
  const srcOf = (i) => { const s = i.getAttribute("src") || ""; return !s || s.startsWith("data:") ? i.getAttribute("data-src") || s : s; };
  const eid = (el) => el.getAttribute("data-eid") || undefined;
  const scopeOf = (el) => { const s = el.closest("[data-composition-scope]"); return s && root.contains(s) ? s.getAttribute("data-composition-scope") : undefined; };
  const base = (kind, el, extra) => Object.assign({ kind, eid: eid(el), scope: scopeOf(el), sample: !!el.closest("[data-hidden-template-sample]") || undefined, style: { desktop: {} }, children: [] }, extra || {});

  const richCode = (el) => !!el.querySelector("img,svg,picture,video,iframe,table,ul,ol,form,input,button,a[href],details") || [...el.querySelectorAll("*")].some((e) => !/^(STYLE|SCRIPT)$/.test(e.tagName) && decorated(e));
  const element = (w) => {
    const a = w.firstElementChild; if (!a) return null;
    const cls = a.classList;
    if (cls.contains("container-wrapper") || cls.contains("container")) {
      const c = cls.contains("container") ? a : a.querySelector(":scope > .container");
      const boxes = c ? [...c.children].filter((b) => b.classList.contains("container-box")) : [];
      const cw = c ? c.getBoundingClientRect().width : 0;
      const n = base("container", w, { widths: boxes.map((b) => cw ? Math.round(b.getBoundingClientRect().width / cw * 1000) / 10 : 0) });
      n.style.desktop = style(c || a);
      n.children = boxes.map((b) => { const bn = base("box", b); bn.style.desktop = style(b); bn.children = walk(b); return bn; });
      // Visual order of the boxes (CSS order / row-reverse), kept apart from the DOM order:
      // template containers already carry it natively, new ones are built in this order.
      const rev = /reverse/.test(n.style.desktop.direction || "");
      const order = boxes.map((b, i) => ({ i, o: +getComputedStyle(b).order || 0 })).sort((x, y) => x.o - y.o || (rev ? y.i - x.i : x.i - y.i)).map((x) => x.i);
      if (order.some((v, i) => v !== i)) n.visualOrder = order;
      return n;
    }
    // Funnelish nests a text as wrapper › .el-N › .paragraph (template, Organizer) or, in
    // other editor versions, wrapper › .paragraph.el-N (Ear Cleaner, 2026-12-23: 32 texts
    // were read as "unknown" and published as custom-code blocks). Both are the same element.
    const para = cls.contains("paragraph") ? a : a.querySelector(":scope > .paragraph"),
      head = cls.contains("headline") ? a : a.querySelector(":scope > .headline");
    if (para || head) {
      const outer = para || head, inner = outer.querySelector(".paragraph-inner,.headline-inner") || outer;
      const block = inner.firstElementChild || inner;
      const n = base(para ? "paragraph" : "headline", w, { html: clean(inner), text: (inner.textContent || "").replace(/\s+/g, " ").trim() });
      n.style.desktop = style(outer, block);
      const bs = getComputedStyle(block);
      if (block !== inner) {
        const add = (k, p) => { for (const s of ["top", "right", "bottom", "left"]) n.style.desktop[k][s] += px(bs[p + s[0].toUpperCase() + s.slice(1)]); };
        add("padding", "padding"); add("margin", "margin");
      }
      return n;
    }
    if (cls.contains("img")) {
      const img = a.querySelector("img");
      const n = base("image", w, Object.assign({ img: img ? { src: srcOf(img), alt: img.getAttribute("alt") || "", width: Math.round(img.getBoundingClientRect().width), height: Math.round(img.getBoundingClientRect().height), naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, fit: getComputedStyle(img).objectFit } : { src: "", alt: "", width: 0, height: 0 } }, cls.contains("pointer") ? link(a) : {}));
      n.style.desktop = style(a, a);
      n.requiredProductImage = img?.hasAttribute("data-product-image") || undefined;
      if (img) { const is = getComputedStyle(img); n.style.desktop.radius = px(is.borderTopLeftRadius) || n.style.desktop.radius; n.style.desktop.imgWidth = Math.round(img.getBoundingClientRect().width); }
      return n;
    }
    if (cls.contains("btn-container")) {
      const b = a.querySelector(".btn") || a;
      const head = b.querySelector(".btn-headline") || b;
      const sub = [...b.querySelectorAll(".btn-subheadline,.btn-sub-headline,.btn-subtitle")].find((x) => !hiddenWithin(x));
      const n = base(b.classList.contains("btn-v2") ? "buttonV2" : "button", w, Object.assign({ html: clean(b), text: (head.textContent || "").replace(/\s+/g, " ").trim(), subtitle: sub ? (sub.textContent || "").replace(/\s+/g, " ").trim() : "" }, link(b)));
      n.style.desktop = style(b, head.querySelector("p,span,strong") || head);
      return n;
    }
    if (cls.contains("spacer")) { const n = base("spacer", w); const inner = a.querySelector(".inner-spacer") || a; n.style.desktop = style(inner); const cs = getComputedStyle(inner); n.style.desktop.borderWidth = px(cs.borderTopWidth) || px(cs.height); n.style.desktop.borderColor = hex(cs.borderTopColor !== "rgba(0, 0, 0, 0)" ? cs.borderTopColor : cs.backgroundColor); return n; }
    if (cls.contains("custom")) {
      const inner = a.querySelector(".custom-inner") || a;
      // A competitor page built as one custom-code block (Zenvia, 2026-12-18: the whole
      // advertorial in 429 KB of HTML) is page content: read natively like any other site.
      // Small widgets (stock bar, review card, badge row) have no headings and stay code.
      if (inner.querySelector("h1,h2,h3") && inner.querySelectorAll("p").length >= 5) return raw(inner);
      // Only headings and paragraphs (a shipping note): native texts, not a block of code.
      const plainText = inner.querySelector("h1,h2,h3,h4,p") && words(inner) && !richCode(inner);
      if (plainText) { const texts = raw(inner); if (texts.length && texts.every((t) => /^(headline|paragraph)$/.test(t.kind))) return texts; }
      const n = base("custom", w, { html: pinStyles(inner) }); n.style.desktop = style(a); return n;
    }
    if (cls.contains("faq-wrapper")) {
      const d = a.querySelector("details"), s = d && d.querySelector("summary"), body = d && [...d.children].find((x) => x.tagName !== "SUMMARY");
      const n = base("faq", w, { title: s ? (s.textContent || "").replace(/\s+/g, " ").trim() : "", html: body ? clean(body) : "", open: !!(d && d.open) });
      n.style.desktop = style(d || a, s || d || a);
      return n;
    }
    if (cls.contains("image-slider")) {
      const main = [...a.querySelectorAll(".is-image-wrapper img")].filter((i) => !hiddenWithin(i));
      const thumbs = [...a.querySelectorAll(".is-thumbs-wrapper img")].filter((i) => !hiddenWithin(i)).slice(1);
      const n = base("imageSlider", w, { slides: [...main, ...thumbs].map((i) => srcOf(i)).filter((s, i, all) => s && all.indexOf(s) === i) });
      n.requiredProductImage = main[0]?.hasAttribute("data-product-image") || undefined;
      n.style.desktop = style(a);
      return n;
    }
    if (/form-element|product-list|order-bump|order-summary|payment-form/.test(a.className)) { const n = base("native", w); n.style.desktop = style(a); return n; }
    const n = base("unknown", w, { html: pinStyles(a), text: (a.textContent || "").replace(/\s+/g, " ").trim() });
    n.style.desktop = style(a);
    return n;
  };

  // Competitor HTML that is not Funnelish markup (a Shopify store, a custom site):
  // read it as native components instead of dropping it (Lungs Pills, 2026-12-17:
  // the whole advertorial article and half the sales page were lost).
  const BLOCK = /^(block|flex|grid|list-item|table|flow-root|table-row|table-cell|inline-flex|inline-grid)$/;
  const MEDIA = /^(IMG|SVG|VIDEO|PICTURE|IFRAME|CANVAS)$/;
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !hiddenWithin(el); };
  const words = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
  const inlineOnly = (el) => ![...el.querySelectorAll("*")].some((e) => e.tagName !== "BR" && (MEDIA.test(e.tagName) || /^(H[1-6]|P|UL|OL|TABLE|DETAILS|BLOCKQUOTE)$/.test(e.tagName) || BLOCK.test(getComputedStyle(e).display)));
  // The text blocks and images inside an element: the same block on the desktop and phone trees.
  const signature = (el) => [...el.querySelectorAll("[data-funnel-block],[data-funnel-text]")].map((e) => e.getAttribute("data-funnel-block") || e.getAttribute("data-funnel-text")).join(",") + "|" + [...el.querySelectorAll("img")].map((i) => i.getAttribute("src") || "").join(",");
  const decorated = (el) => { const cs = getComputedStyle(el); return hex(cs.backgroundColor) !== "transparent" && hex(cs.backgroundColor) !== "" || ["Top", "Right", "Bottom", "Left"].some((s) => px(cs["border" + s + "Width"]) > 0 && cs["border" + s + "Style"] !== "none") || cs.boxShadow !== "none" || /url\(/.test(cs.backgroundImage); };
  // A small box drawn by an absolutely placed ::before (the competitor's checkbox before each
  // criterion) is kept as an inline box at the start of the text, in the same place.
  const marker = (el) => {
    const ps = getComputedStyle(el, "::before"), cs = getComputedStyle(el);
    if (ps.content !== '""' || ps.position !== "absolute") return "";
    const w = px(ps.width), h = px(ps.height), bw = px(ps.borderTopWidth), bg = hex(ps.backgroundColor), bc = hex(ps.borderTopColor);
    if (!w || !h || w > 24 || h > 24 || (!(bw > 0 && ps.borderTopStyle !== "none") && bg === "transparent")) return "";
    const pad = px(cs.paddingLeft), left = px(ps.left), size = w + 2 * bw;
    if (pad < size) return "";
    const border = bw > 0 ? "border:" + bw + "px " + ps.borderTopStyle + " " + bc + ";" : "";
    const fill = bg !== "transparent" ? "background:" + bg + ";" : "";
    return '<span style="display:inline-block;box-sizing:content-box;width:' + w + "px;height:" + h + "px;" + border + fill + "border-radius:" + ps.borderTopLeftRadius + ";margin-left:" + (left - pad) + "px;margin-right:" + (pad - left - size) + 'px;vertical-align:-' + Math.round(bw + h * 0.15) + 'px"></span>';
  };
  const textNode = (kind, el) => { const n = base(kind, el, { html: marker(el) + clean(el), text: words(el) }); n.style.desktop = style(el, el); return n; };
  const listNode = (el) => { const n = base("paragraph", el, { html: "<" + el.tagName.toLowerCase() + ">" + clean(el) + "</" + el.tagName.toLowerCase() + ">", text: words(el) }); n.style.desktop = style(el, el.querySelector("li") || el); return n; };
  const imageNode = (img, holder) => {
    const n = base("image", holder || img, Object.assign({ img: { src: srcOf(img), alt: img.getAttribute("alt") || "", width: Math.round(img.getBoundingClientRect().width), height: Math.round(img.getBoundingClientRect().height), naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, fit: getComputedStyle(img).objectFit } }, img.closest("a") ? link(img) : {}));
    n.style.desktop = style(holder || img, holder || img);
    n.style.desktop.imgWidth = Math.round(img.getBoundingClientRect().width);
    n.style.desktop.radius = px(getComputedStyle(img).borderTopLeftRadius) || n.style.desktop.radius;
    return n;
  };
  const raw = (el) => {
    if (/^(STYLE|SCRIPT|LINK|NOSCRIPT|TEMPLATE|INPUT|SELECT|TEXTAREA|OPTION|META)$/.test(el.tagName)) return [];
    // Our own components placed inside competitor markup are read as usual.
    if (el.hasAttribute("data-library-adapted")) return [libraryBlock(el)];
    if (el.classList.contains("element-wrapper")) { const n = element(el); return n ? [].concat(n) : []; }
    if (el.querySelector(".element-wrapper,.section_row")) return walk(el);
    if (el.tagName === "DETAILS") {
      const q = el.querySelector(":scope > summary");
      if (!q || !words(q) || hiddenWithin(el)) return [];
      const body = [...el.children].filter((x) => x !== q);
      const n = base("faq", el, { title: words(q), html: body.map((b) => /^(UL|OL)$/.test(b.tagName) ? "<" + b.tagName.toLowerCase() + ">" + clean(b) + "</" + b.tagName.toLowerCase() + ">" : clean(b)).join(""), open: !!el.open });
      n.style.desktop = style(el, q);
      return [n];
    }
    // display: contents (a theme's <div class="js"> wrapper) has no box of its own.
    if (hiddenWithin(el) || (!shown(el) && getComputedStyle(el).display !== "contents")) return [];
    // A table's icons and columns carry meaning. Keep the table together
    // whether the source uses HTML table elements or accessible grid markup.
    if (el.matches('table,[role="table"]') && !el.querySelector('form,input,button,a[href]')) {
      const n = base("custom", el, { html: pinStyles(el, true), text: words(el) });
      return [n];
    }
    if (el.tagName === "IMG") return el.getBoundingClientRect().width >= 24 ? [imageNode(el)] : [];
    if (el.tagName === "PICTURE") { const img = el.querySelector("img"); return img && shown(img) ? [imageNode(img, el)] : []; }
    if (MEDIA.test(el.tagName)) return [];
    if (/^H[1-6]$/.test(el.tagName)) return words(el) ? [textNode("headline", el)] : [];
    if (/^(UL|OL)$/.test(el.tagName)) return words(el) ? [listNode(el)] : [];
    if (/^(P|BLOCKQUOTE|FIGCAPTION|LI|DT|DD|LABEL|SPAN|STRONG|EM|B|SMALL)$/.test(el.tagName) || inlineOnly(el)) {
      if (!words(el)) return [];
      if (inlineOnly(el)) {
        const n = textNode("paragraph", el);
        // A short label in a filled circle or pill (step number, badge) keeps its fill.
        if (decorated(el) && words(el).length <= 12) { const c = base("container", el, { widths: [100] }); c.style.desktop = style(el, el); const b = base("box", el); b.style.desktop = {}; b.children = [n]; c.children = [b]; return [c]; }
        return [n];
      }
    }
    const kids = [...el.children].filter((c) => !/^(STYLE|SCRIPT|LINK|NOSCRIPT|TEMPLATE)$/.test(c.tagName));
    // Side by side children (a flex/grid row of cards or of number + text): a container.
    const cs = getComputedStyle(el);
    const visibleKids = kids.filter((c) => shown(c));
    if (visibleKids.length >= 2 && /flex|grid/.test(cs.display)) {
      const rects = visibleKids.map((c) => c.getBoundingClientRect());
      const sameRow = rects.filter((r) => Math.abs(r.top - rects[0].top) < Math.max(8, rects[0].height / 2)).length;
      const sig = signature(el);
      if (known ? known.has(sig) : sameRow >= 2) {
        const w = el.getBoundingClientRect().width;
        const n = base("container", el, { sig, widths: visibleKids.map((c) => w ? Math.round(c.getBoundingClientRect().width / w * 1000) / 10 : 0) });
        n.style.desktop = style(el, el);
        // Side by side here, or stacked (the same block on a phone).
        n.style.desktop.direction = sameRow >= 2 ? "row" : "column";
        n.children = visibleKids.map((c) => { const b = base("box", c); b.style.desktop = style(c, c); b.children = raw(c); return b; });
        return [n];
      }
    }
    const inner = [];
    // Text written straight into a block next to other elements.
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && node.textContent.trim()) { const p = base("paragraph", el, { html: node.textContent.trim(), text: node.textContent.trim() }); p.style.desktop = style(el, el); inner.push(p); }
      else if (node.nodeType === 1) inner.push(...raw(node));
    }
    // A card (own background, border or shadow) keeps its frame as a one-box container.
    const cardSig = inner.length && decorated(el) ? signature(el) : "";
    if (cardSig && (known ? known.has(cardSig) : el.getBoundingClientRect().width < (root.getBoundingClientRect().width || 1) * 0.98)) {
      const n = base("container", el, { sig: cardSig, widths: [100] });
      n.style.desktop = style(el, el);
      n.style.desktop.direction = "column";
      const b = base("box", el); b.style.desktop = {}; b.children = inner; n.children = [b];
      return [n];
    }
    return inner;
  };

  // A library block (our reviews) is one section, so section 5 recognises it whole.
  // The comparison table is read field by field: rebuilding it from its boxes lost the icons
  // (SVG), the dark background and the columns (Towella, 2026-12-25).
  const libraryBlock = (el) => {
    const n = base("section", el); n.style.desktop = style(el); n.children = walk(el);
    if (el.getAttribute("data-library-adapted") === "comparison-table") {
      const field = (s) => { const e = el.querySelector(s); return e && !hiddenWithin(e) ? words(e) : ""; };
      const photo = el.querySelector(".vc-product .vc-product-image");
      n.comparison = {
        title: field(".vc-title"), subtitle: field(".vc-subtitle") || null, otherName: field(".vc-other .vc-product-name"),
        productName: field(".vc-product .vc-product-name"), productImage: photo ? srcOf(photo) : null,
        features: [...el.querySelectorAll(".vc-product .vc-feature-text")].map(words).filter(Boolean),
      };
    }
    return n;
  };
  const walk = (parent) => {
    const out = [];
    for (const el of parent.children) {
      if (el.tagName === "STYLE" || el.tagName === "SCRIPT" || el.tagName === "LINK") continue;
      if (el.hasAttribute("data-composed-feature-lead")) {
        if (shown(el) && words(el)) {
          const lead = textNode("paragraph", el);
          lead.scope = "composed-feature-lead";
          out.push(lead);
        }
        continue;
      }
      if (el.hasAttribute("data-composition-scope") && el !== root) { const n = base("scope", el, { scope: el.getAttribute("data-composition-scope") }); n.style.desktop = style(el); n.children = walk(el); out.push(n); continue; }
      if (el.classList.contains("section") && (/(^|\s)el-\d+/.test(el.className) || el.querySelector(":scope > .section_row"))) { const n = base("section", el); n.style.desktop = style(el); n.children = walk(el); out.push(n); continue; }
      if (el.classList.contains("section_row")) {
        const cols = [...el.children].filter((c) => c.classList.contains("row-column"));
        const rw = el.getBoundingClientRect().width;
        const n = base("row", el, { widths: cols.map((c) => rw ? Math.round(c.getBoundingClientRect().width / rw * 1000) / 10 : 0) });
        n.style.desktop = style(el);
        n.children = cols.map((c) => { const cn = base("column", c); cn.style.desktop = style(c); cn.children = walk(c); return cn; });
        out.push(n); continue;
      }
      if (el.hasAttribute("data-library-adapted") && scopeOf(el)) { out.push(libraryBlock(el)); continue; }
      if (el.classList.contains("element-wrapper")) { const n = element(el); if (n) out.push(...[].concat(n)); continue; }
      if (scopeOf(el) && !el.querySelector(".element-wrapper,.section_row")) { out.push(...raw(el)); continue; }
      out.push(...walk(el));
    }
    return out;
  };
  const top = { kind: "root", style: { desktop: style(root) }, children: walk(root) };
  return top;
}`;

/** Match editorial content across viewports. Different wrappers and sibling order
 * do not make a paragraph or an image a different component. */
export function mergeMobile(desktop: LayoutNode, mobile: LayoutNode | null) {
  if (!mobile) return desktop;
  const normalize = (value: string) => value.replace(/\s+/gu, " ").trim();
  const leafKey = (n: LayoutNode) => {
    const text = normalize(n.text || n.title || "");
    const value = n.img?.src || n.slides?.join("\n") || text;
    return value ? JSON.stringify([n.kind, value]) : "";
  };
  const keys = new WeakMap<LayoutNode, string>();
  const keyOf = (n: LayoutNode): string => {
    const cached = keys.get(n);
    if (cached !== undefined) return cached;
    const leaves = (node: LayoutNode): string[] => node.children.length
      ? node.children.flatMap(leaves) : [leafKey(node)].filter(Boolean);
    const content = leaves(n);
    const key = content.length ? JSON.stringify([n.kind, content.sort()]) : "";
    keys.set(n, key);
    return key;
  };
  const collect = (n: LayoutNode): LayoutNode[] => [n, ...n.children.flatMap(collect)];
  const unique = (items: LayoutNode[], key: string, keyFn: (n: LayoutNode) => string) => {
    if (!key) return undefined;
    const matches = items.filter(n => keyFn(n) === key);
    return matches.length === 1 ? matches[0] : undefined;
  };
  const used = new Set<LayoutNode>();
  const zip = (d: LayoutNode, m: LayoutNode | undefined) => {
    if (!m || d.kind !== m.kind || used.has(m)) return;
    used.add(m);
    d.style.mobile = m.style.desktop;
    if (m.widths) d.mobileWidths = m.widths;
    // Custom code is pinned to one viewport: keep the phone version too, or phones get
    // the 1440px layout (safe-scissor sales page, 2026-12-16: 753px wide, 3 squeezed columns).
    if ((d.kind === "custom" || d.kind === "unknown") && m.html && m.html !== d.html) d.mobileHtml = m.html;
    d.children.forEach((c, i) => {
      const byId = !c.scope && c.eid
        ? unique(m.children, `${c.kind}:${c.eid}`, n => !n.scope && n.eid ? `${n.kind}:${n.eid}` : "")
        : undefined;
      const contentKey = keyOf(c);
      const positional = m.children[i];
      // Stable template slots can lack text (e.g. form, spacer or image placeholder).
      // Scoped editorial content is never matched by position alone.
      const legacy = !c.scope && positional && !positional.scope && c.kind === positional.kind &&
        (!c.eid || c.eid === positional.eid) && (c.children.length || !contentKey || contentKey === keyOf(positional));
      const sameContent = unique(d.children, contentKey, keyOf) === c
        ? unique(m.children, contentKey, keyOf) : undefined;
      zip(c, byId ?? sameContent ?? (legacy ? positional : undefined));
    });
  };
  zip(desktop, mobile);
  // A changed heading must not prevent unchanged content groups further down the
  // page from receiving their phone geometry. Match complete, unique groups even
  // when their ancestor scopes or wrappers cannot be paired.
  const desktopGroups = collect(desktop).filter(n => n.scope && n.children.length);
  const mobileGroups = collect(mobile).filter(n => n.scope && n.children.length);
  for (const group of desktopGroups) {
    if (group.style.mobile) continue;
    const key = keyOf(group);
    if (unique(desktopGroups, key, keyOf) === group) zip(group, unique(mobileGroups, key, keyOf));
  }
  // Only an unambiguous leaf may cross wrapper boundaries. Never transfer a
  // container's margins, padding or visibility to a different content group.
  const desktopLeaves = collect(desktop).filter(n => n.scope && !n.children.length);
  const mobileLeaves = collect(mobile).filter(n => n.scope && !n.children.length);
  for (const leaf of desktopLeaves) {
    if (leaf.style.mobile) continue;
    const key = leafKey(leaf);
    if (unique(desktopLeaves, key, leafKey) === leaf) zip(leaf, unique(mobileLeaves, key, leafKey));
  }
  return desktop;
}

export interface PageLayout { desktop: LayoutNode; viewport: { desktop: number; mobile: number } }

export const APPROVED_ORIGIN = "http://approved.local";
const ORIGIN = APPROVED_ORIGIN;
export type AssetResolver = (path: string) => Promise<{ body: Buffer; contentType?: string } | null>;

/** Serves the approved HTML at APPROVED_ORIGIN/approved with its local assets; refuses every other request. */
export async function serveApproved(page: Page, html: string, resolve: AssetResolver) {
  await page.route("**/*", async (r) => {
    const url = r.request().url();
    if (url.startsWith("data:")) return r.continue();
    if (url === ORIGIN + "/approved") return r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
    if (url.startsWith(ORIGIN + "/")) {
      const found = await resolve(new URL(url).pathname).catch(() => null);
      if (found) return r.fulfill({ status: 200, body: found.body, contentType: found.contentType });
    }
    return r.abort();
  });
}

/**
 * Loads the approved HTML in an isolated page and extracts the layout of the desktop
 * composition at 1440px and of the mobile composition at 390px. Only the page and the
 * local assets that resolve() returns are served; every other request is refused.
 */
export async function extractPageLayout(
  page: Page,
  html: string,
  resolve: AssetResolver = async () => null,
): Promise<PageLayout> {
  await serveApproved(page, html, resolve);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(ORIGIN + "/approved", { waitUntil: "load", timeout: 120000 });
  // Lazy images: load every one so the geometry is the approved one.
  await page.evaluate(`Promise.all([...document.images].map((i) => { if (i.getAttribute("loading") === "lazy") i.loading = "eager"; const s = i.getAttribute("src") || ""; if ((!s || s.startsWith("data:")) && i.dataset.src) i.src = i.dataset.src; return i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 5000); }); }))`);
  const hasLayouts = await page.evaluate(`!!document.querySelector('[data-visual-layout="desktop"]')`);
  const desktopRoot = hasLayouts ? '[data-visual-layout="desktop"]' : "body";
  const mobileRoot = hasLayouts ? '[data-visual-layout="mobile"]' : "body";
  const desktop = (await page.evaluate(`(${EXTRACT_LAYOUT})(${JSON.stringify(desktopRoot)})`)) as LayoutNode;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const sigs: string[] = [];
  const collect = (n: LayoutNode) => { if (n.kind === "container" && n.sig !== undefined) sigs.push(n.sig); n.children.forEach(collect); };
  if (desktop) collect(desktop);
  const mobile = (await page.evaluate(`(${EXTRACT_LAYOUT})(${JSON.stringify(mobileRoot)}, ${JSON.stringify(sigs)})`)) as LayoutNode | null;
  await page.unroute("**/*");
  if (!desktop) throw Error("Página aprovada sem composição desktop.");
  return { desktop: mergeMobile(desktop, mobile), viewport: { desktop: 1440, mobile: 390 } };
}
