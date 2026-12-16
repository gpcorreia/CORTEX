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
  radius?: number;
  direction?: string;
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
  /** FAQ shown open. */
  open?: boolean;
  slides?: string[];
  /** Visual order of a container's boxes when it differs from the DOM order. */
  visualOrder?: number[];
  /** Column / box widths in percent, for rows and containers. */
  widths?: number[];
  style: { desktop: LayoutStyle; mobile?: LayoutStyle };
  children: LayoutNode[];
}

// Runs in the page. Plain JS string: tsx helpers (__name) are not available there.
export const EXTRACT_LAYOUT = String.raw`(rootSelector) => {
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
  const PINNED = ["display", "flex-direction", "flex-wrap", "align-items", "justify-content", "gap", "font-family", "font-size", "font-weight", "font-style", "line-height", "color", "background-color", "background-image", "background-size", "background-position", "background-repeat", "padding", "margin", "border-top", "border-right", "border-bottom", "border-left", "border-radius", "text-align", "text-decoration", "letter-spacing", "box-shadow", "max-width", "object-fit", "object-position"];
  const pinStyles = (el) => {
    const c = el.cloneNode(true);
    const originals = [el, ...el.querySelectorAll("*")], copies = [c, ...c.querySelectorAll("*")];
    copies.forEach((e, i) => {
      const o = originals[i]; if (!o || i === 0) return;
      const cs = getComputedStyle(o);
      const parts = PINNED.map((p) => { let v = cs.getPropertyValue(p); if (p === "font-family") v = family(v); if (p === "background-image") v = v.replace(location.origin, ""); return v && v !== "none" && v !== "normal" && v !== "0px" && v !== "rgba(0, 0, 0, 0)" ? p + ":" + v : ""; }).filter(Boolean);
      if (!o.children.length && !(o.textContent || "").trim() || o.tagName === "IMG" || o.tagName === "SVG") parts.push("width:" + cs.width, "height:" + cs.height);
      if (cs.display === "none") parts.push("display:none");
      // Grid tracks were lost (only "display:grid" was pinned), so side-by-side
      // cards stacked on desktop (safe-scissor advertorial, 2026-12-16). Keep the
      // desktop proportions as fr and stack them on phones (rule below).
      if (/grid/.test(cs.display)) {
        const tracks = cs.gridTemplateColumns.split(/\s+(?![^(]*\))/).filter((t) => /px$/.test(t));
        if (tracks.length > 1) {
          parts.push("grid-template-columns:" + tracks.map((t) => "minmax(0," + Math.max(1, Math.round(px(t))) + "fr)").join(" "));
          e.classList.add("fl-stack");
        }
      }
      // Named areas place the cells (safe-scissor advertorial, 2026-12-16: "media head" /
      // "media body"); without them the text fell under the photo and the page grew 45%.
      if (/grid/.test(cs.display) && cs.gridTemplateAreas && cs.gridTemplateAreas !== "none") parts.push("grid-template-areas:" + cs.gridTemplateAreas);
      const parentCs = o.parentElement ? getComputedStyle(o.parentElement) : null;
      if (parentCs && /grid/.test(parentCs.display)) for (const g of ["grid-row", "grid-column"]) { const v = cs.getPropertyValue(g); if (v && !/^auto( \/ auto)?$/.test(v)) parts.push(g + ":" + v); }
      e.setAttribute("style", parts.join(";"));
    });
    const out = clean(c);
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
      borderWidth: px(cs.borderTopWidth), borderColor: hex(cs.borderTopColor), borderStyle: cs.borderTopStyle,
      radius: px(cs.borderTopLeftRadius), direction: cs.flexDirection, alignItems: cs.alignItems, justifyContent: cs.justifyContent,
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
    });
    return out;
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

  const element = (w) => {
    const a = w.firstElementChild; if (!a) return null;
    const cls = a.classList;
    if (cls.contains("container-wrapper")) {
      const c = a.querySelector(":scope > .container");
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
    const para = a.querySelector(":scope > .paragraph"), head = a.querySelector(":scope > .headline");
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
    if (cls.contains("custom")) { const n = base("custom", w, { html: pinStyles(a.querySelector(".custom-inner") || a) }); n.style.desktop = style(a); return n; }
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
      n.style.desktop = style(a);
      return n;
    }
    if (/form-element|product-list|order-bump|order-summary|payment-form/.test(a.className)) { const n = base("native", w); n.style.desktop = style(a); return n; }
    const n = base("unknown", w, { html: pinStyles(a), text: (a.textContent || "").replace(/\s+/g, " ").trim() });
    n.style.desktop = style(a);
    return n;
  };

  const walk = (parent) => {
    const out = [];
    for (const el of parent.children) {
      if (el.tagName === "STYLE" || el.tagName === "SCRIPT" || el.tagName === "LINK") continue;
      if (el.hasAttribute("data-composition-scope") && el !== root) { const n = base("scope", el, { scope: el.getAttribute("data-composition-scope") }); n.style.desktop = style(el); n.children = walk(el); out.push(n); continue; }
      if (el.classList.contains("section")) { const n = base("section", el); n.style.desktop = style(el); n.children = walk(el); out.push(n); continue; }
      if (el.classList.contains("section_row")) {
        const cols = [...el.children].filter((c) => c.classList.contains("row-column"));
        const rw = el.getBoundingClientRect().width;
        const n = base("row", el, { widths: cols.map((c) => rw ? Math.round(c.getBoundingClientRect().width / rw * 1000) / 10 : 0) });
        n.style.desktop = style(el);
        n.children = cols.map((c) => { const cn = base("column", c); cn.style.desktop = style(c); cn.children = walk(c); return cn; });
        out.push(n); continue;
      }
      if (el.classList.contains("element-wrapper")) { const n = element(el); if (n) out.push(n); continue; }
      out.push(...walk(el));
    }
    return out;
  };
  const top = { kind: "root", style: { desktop: style(root) }, children: walk(root) };
  return top;
}`;

/** Merge the mobile tree's styles into the desktop tree, matching nodes by position. */
export function mergeMobile(desktop: LayoutNode, mobile: LayoutNode | null) {
  const zip = (d: LayoutNode, m: LayoutNode | undefined) => {
    if (!m || m.kind !== d.kind || (d.eid && m.eid && d.eid !== m.eid)) return;
    d.style.mobile = m.style.desktop;
    // Custom code is pinned to one viewport: keep the phone version too, or phones get
    // the 1440px layout (safe-scissor sales page, 2026-12-16: 753px wide, 3 squeezed columns).
    if ((d.kind === "custom" || d.kind === "unknown") && m.html && m.html !== d.html) d.mobileHtml = m.html;
    d.children.forEach((c, i) => zip(c, m.children[i]));
  };
  zip(desktop, mobile ?? undefined);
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
  const mobile = (await page.evaluate(`(${EXTRACT_LAYOUT})(${JSON.stringify(mobileRoot)})`)) as LayoutNode | null;
  await page.unroute("**/*");
  if (!desktop) throw Error("Página aprovada sem composição desktop.");
  return { desktop: mergeMobile(desktop, mobile), viewport: { desktop: 1440, mobile: 390 } };
}
