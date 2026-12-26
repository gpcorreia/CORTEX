import type { VisualSnapshot } from "./originalCapture.js";

/**
 * The map of a competitor page: what every text and picture IS (hero, feature, review, FAQ,
 * footer…), decided by an agent that looks at the page (pageReader.ts), and applied by the
 * code below. The composer used to guess it from the HTML (sections, classes, font sizes);
 * pages that look the same are built differently and each new structure broke it
 * (Teeth Paste, 2026-12-21: hero and features shared a wrapper and all left as "hero").
 * Nothing here reads classes or nesting to decide meaning.
 */
export const DROPPED_ROLES = ["navigation", "urgency", "breadcrumb", "hero", "bundles", "contact", "footer", "sidebar", "popup", "sticky", "junk"] as const;
export const KEPT_ROLES = ["article_header", "story", "feature", "reviews", "faq", "comparison", "ingredients", "guarantee", "offer", "cta", "press", "other"] as const;
export type SectionRole = (typeof DROPPED_ROLES)[number] | (typeof KEPT_ROLES)[number];
export const isDropped = (role: string) => (DROPPED_ROLES as readonly string[]).includes(role);

export interface PageItem {
  key: string;
  kind: "text" | "image" | "video";
  text: string;
  tag: string;
  button: boolean;
  hidden: boolean;
  size: number;
  rect: { x: number; y: number; width: number; height: number };
}
export interface MapSection {
  role: SectionRole;
  name: string;
  items: number[];
  title: number;
  subtitle: number;
  texts: number[];
  image: number;
  caption: number;
  /** Aggregate review proof, including figures printed inside a source image. */
  rating?: string;
  reviewCount?: string;
  reviews: { name: number; nameText: string; texts: number[]; photo: number }[];
  faq: { question: number; answers: number[] }[];
}
export interface PageMap {
  /** Digest of the snapshots it was read from. */
  digest: string;
  /** Item n is keys[n - 1]. */
  keys: string[];
  texts: string[];
  kinds: PageItem["kind"][];
  title: number;
  headings: number[];
  sections: MapSection[];
  hero: {
    title: number; price: number; cta: number; caption: number;
    usps: number[][];
    review: number[]; reviewer: string;
    rating: string; reviewCount: string;
    image: number; gallery: number[];
  };
  customerCount: string;
}
export interface Person { source: string; target: string }
export interface PageMapFile { version: 1; people: Person[]; notes: string[]; pages: Record<string, PageMap> }

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const textOf = (e: Element) => {
  if (!e.querySelector("style,script")) return clean(e.textContent || "");
  const copy = e.cloneNode(true) as Element;
  copy.querySelectorAll("style,script").forEach((x) => x.remove());
  return clean(copy.textContent || "");
};
export const mediaKey = (url: string) => {
  try { return decodeURIComponent(url).replace(/^https?:/, "").split(/[?#]/)[0]; } catch { return url; }
};
interface Found { item: PageItem; element: Element; block?: string }

/** Every text, picture and video of one view, in page order. Texts already carry their
 *  data-funnel-* block ids; keys are content + occurrence, so both views share them. */
export function readItems(root: Element, snapshot: VisualSnapshot): Found[] {
  const metrics = new Map(snapshot.nodes.map((n) => [n.id, n]));
  const urls = new Map<string, { url: string; kind: string }>();
  for (const o of snapshot.occurrences) {
    const old = urls.get(o.node);
    if (!old || (old.kind === "background" && o.kind !== "background")) if (o.url && !o.url.startsWith("data:")) urls.set(o.node, { url: o.url, kind: o.kind });
  }
  const seen = new Map<string, number>();
  const found: Found[] = [];
  const near = (e: Element) => {
    for (let x: Element | null = e; x; x = x.parentElement) {
      const n = metrics.get(x.getAttribute("data-visual-node") || "");
      if (n) return n;
    }
  };
  for (const e of [...root.querySelectorAll("*")]) {
    if (e.closest("style,script,noscript,template")) continue;
    const n = near(e);
    const rect = n ? { x: n.rect.x, y: n.rect.y, width: n.rect.width, height: n.rect.height } : { x: 0, y: 0, width: 0, height: 0 };
    const hidden = !n || rect.width <= 1 || rect.height <= 1 || n.style.display === "none" || n.style.visibility === "hidden" || n.style.opacity === "0" ||
      Boolean(snapshot.width && (rect.x >= snapshot.width || rect.x + rect.width <= 0));
    const push = (base: string, kind: PageItem["kind"], text: string, block?: string) => {
      const count = hidden ? 0 : (seen.get(base) ?? 0) + 1;
      if (!hidden) seen.set(base, count);
      found.push({
        element: e, block,
        item: { key: base + "#" + (hidden ? "h" : count), kind, text, tag: e.tagName.toLowerCase(), hidden, rect,
          button: Boolean(e.closest('a,button,[role=button],[class*="btn" i]')), size: Math.round(parseFloat(n?.style["font-size"] || "0")) },
      });
    };
    const block = e.getAttribute("data-funnel-block");
    if (block) push("t:" + block, "text", textOf(e), block);
    for (const id of (e.getAttribute("data-funnel-text") || "").split(/\s+/).filter(Boolean)) {
      const node = e.childNodes[Number(e.getAttribute("data-funnel-text-" + id))];
      push("t:" + id, "text", clean(node?.textContent || ""), id);
    }
    const media = urls.get(e.getAttribute("data-visual-node") || "");
    if (e.tagName === "IMG" || e.tagName === "VIDEO") {
      const convertedVideo = e.getAttribute("data-competitor-video");
      const url = convertedVideo || media?.url || e.getAttribute("data-src") || e.getAttribute("src") || "";
      // Ticks, stars and flags follow the text they decorate.
      if (url && !url.startsWith("data:") && (hidden || Math.max(rect.width, rect.height) >= 40))
        push((e.tagName === "IMG" && !convertedVideo ? "i:" : "v:") + mediaKey(url), e.tagName === "IMG" && !convertedVideo ? "image" : "video", e.getAttribute("alt") || "");
    } else if (media?.kind === "background" && !hidden && rect.width >= 150 && rect.height >= 100 && !e.querySelector("[data-funnel-block],[data-funnel-text],img,video"))
      push("i:" + mediaKey(media.url), "image", "");
  }
  return found;
}
const base = (key: string) => key.slice(0, key.lastIndexOf("#"));

/** One numbered list for both views: the desktop order, plus what only mobile shows. */
export function mergeItems(desktop: Found[], mobile: Found[], limit = 900): (PageItem & { view: "both" | "desktop" | "mobile" })[] {
  const shown = new Set([...desktop, ...mobile].filter((f) => !f.item.hidden).map((f) => base(f.item.key)));
  // Hidden content is listed only when it shows nowhere (closed FAQ answers, tabs).
  const usable = (list: Found[]) => {
    const once = new Set<string>();
    return list.filter(({ item, element }) => {
      if (once.has(item.key)) return false;
      once.add(item.key);
      if (!item.text && item.kind === "text") return false;
      return !item.hidden || (item.kind === "text" && !shown.has(base(item.key)) && !element.closest("header,nav,footer,dialog,[role=dialog]"));
    });
  };
  const a = usable(desktop), b = usable(mobile), inB = new Set(b.map((f) => f.item.key)), inA = new Set(a.map((f) => f.item.key));
  const out: (PageItem & { view: "both" | "desktop" | "mobile" })[] = a.map(({ item }) => ({ ...item, view: inB.has(item.key) ? "both" : "desktop" }));
  let previous = "";
  for (const { item } of b) {
    if (!inA.has(item.key)) out.splice(out.findIndex((x) => x.key === previous) + 1, 0, { ...item, view: "mobile" });
    previous = item.key;
  }
  const hidden = out.filter((x) => x.hidden).length;
  return out.length > limit && hidden ? out.filter((x) => !x.hidden) : out;
}

/** Item numbers of one view's elements. */
export class MappedView {
  readonly numbers = new Map<Element, number[]>();
  private readonly byNumber = new Map<number, { element: Element; block?: string }[]>();
  constructor(readonly map: PageMap, readonly root: Element, readonly snapshot: VisualSnapshot) {
    const index = new Map(map.keys.map((k, i) => [k, i + 1]));
    const last = new Map<string, number>();
    map.keys.forEach((k, i) => last.set(base(k), i + 1));
    for (const { item, element, block } of readItems(root, snapshot)) {
      // The same text more often in this view than in the map: treat it as its last occurrence.
      const marker = 'data-page-map-item-' + (block || 'media');
      const saved = element.getAttribute('data-page-map-digest') === (map.digest || '') ? Number(element.getAttribute(marker)) : 0;
      const n = saved || (index.get(item.key) ?? (item.hidden ? -1 : last.get(base(item.key))) ?? 0);
      if (!n) { if (item.hidden && item.kind === "text") this.add(element, -1, block); continue; }
      // Repeated text keeps its original occurrence after earlier sections are cut.
      element.setAttribute('data-page-map-digest', map.digest || '');
      element.setAttribute(marker, String(n));
      this.add(element, n, block);
    }
  }
  private add(element: Element, n: number, block?: string) {
    this.numbers.set(element, [...(this.numbers.get(element) || []), n]);
    if (n > 0) this.byNumber.set(n, [...(this.byNumber.get(n) || []), { element, block }]);
  }
  /** An element was exchanged (a video for its GIF). */
  swap(from: Element, to: Element) {
    const n = this.numbers.get(from);
    if (!n) return;
    this.numbers.delete(from); this.numbers.set(to, n);
    for (const list of this.byNumber.values()) for (const x of list) if (x.element === from) x.element = to;
  }
  get(n: number) { return n > 0 ? this.byNumber.get(n)?.find((x) => this.root.contains(x.element)) : undefined; }
  /** Block id of a text item (also when this view does not show it). */
  block(n: number) { const k = this.map.keys[n - 1]; return k?.startsWith("t:") ? base(k).slice(2) : undefined; }

  /** Removes the largest boxes that hold only dropped items; returns what left. */
  cut(drop: (n: number) => boolean, removed: (e: Element) => void = () => {}) {
    const metrics = new Map(this.snapshot.nodes.map(n => [n.id,n]));
    const smallDecoration = (e: Element) => {
      const images=[...(e.matches('img,svg')?[e]:[]),...e.querySelectorAll('img,svg')];
      return !textOf(e) && images.length>0 && images.every(image=>{const r=metrics.get(image.getAttribute('data-visual-node')||'')?.rect;return r&&r.width<=40&&r.height<=40;});
    };
    const count = (e: Element): [number, number] => {
      let keep = 0, gone = 0;
      for (const n of this.numbers.get(e) || []) if (n < 0 || drop(n)) gone++; else keep++;
      for (const c of [...e.children]) { const [k, g] = totals.get(c) ?? count(c); keep += k; gone += g; }
      totals.set(e, [keep, gone]);
      return [keep, gone];
    };
    const totals = new Map<Element, [number, number]>();
    count(this.root);
    const visit = (e: Element) => {
      // Keep references before pruning children: their removal changes text-node indices.
      const textNodes = [...new Set((e.getAttribute("data-funnel-text") || "").split(/\s+/).filter(Boolean))]
        .map((id) => ({ id, node: e.childNodes[Number(e.getAttribute("data-funnel-text-" + id))] }));
      const children = [...e.children].filter((c) => !c.matches("style,link,meta,script"));
      const state = children.map((c) => { const [k, g] = totals.get(c)!; return k ? "keep" : g ? "gone" : "plain"; });
      children.forEach((c, i) => {
        if (state[i] === "keep") return visit(c);
        if (state[i] === "plain") {
          // Dividers and icons follow their neighbours: beside only dropped boxes they go too.
          const before = state.slice(0, i).reverse().find((s) => s !== "plain"), after = state.slice(i + 1).find((s) => s !== "plain");
          if (!(before || after) || ((before === "keep" || after === "keep") && !(after === "gone" && smallDecoration(c)))) return;
        }
        removed(c);
        c.remove();
      });
      const own = this.numbers.get(e) || [];
      if (own.length && own.every((n) => n < 0 || drop(n)) && totals.get(e)![0]) for (const n of [...e.childNodes]) if (n.nodeType === 3) n.remove();
      const retained: string[] = [];
      for (const { id, node } of textNodes) {
        if (node?.nodeType === 3 && node.parentNode === e && node.nodeValue) {
          retained.push(id);
          e.setAttribute("data-funnel-text-" + id, String([...e.childNodes].indexOf(node)));
        } else e.removeAttribute("data-funnel-text-" + id);
      }
      if (retained.length) e.setAttribute("data-funnel-text", retained.join(" "));
      else e.removeAttribute("data-funnel-text");
    };
    visit(this.root);
  }
  /** The box where a section starts: the outermost one that holds nothing of other sections. */
  start(items: Set<number>, preferred?: number) {
    const order = new Map([this.root, ...this.root.querySelectorAll('*')].map((e, i) => [e, i]));
    const matches = [...this.numbers.entries()].filter(([e, ns]) => this.root.contains(e) && ns.some((n) => items.has(n)))
      .sort(([a], [b]) => order.get(a)! - order.get(b)!);
    const first = (preferred ? matches.find(([, ns]) => ns.includes(preferred)) : undefined)?.[0] ?? matches[0]?.[0];
    if (!first) return null;
    const foreign = (e: Element) => [...this.numbers.entries()].some(([x, ns]) => (x === e || e.contains(x)) && ns.some((n) => n > 0 && !items.has(n)));
    let box = first;
    while (box.parentElement && box !== this.root && box.parentElement !== this.root && !foreign(box.parentElement)) box = box.parentElement;
    return box;
  }
  /** A detached copy of a text item with its translation marker, as a `tag` element. */
  copy(n: number, tag = "span") {
    const found = this.get(n), id = this.block(n);
    if (!found || !id) return null;
    const { element } = found, target = element.ownerDocument.createElement(tag);
    if (element.getAttribute("data-funnel-block") === id) {
      target.innerHTML = element.innerHTML;
      target.setAttribute("data-funnel-block", id);
    } else {
      const node = element.childNodes[Number(element.getAttribute("data-funnel-text-" + id))];
      target.textContent = clean(node?.textContent || "");
      target.setAttribute("data-funnel-text", id);
      target.setAttribute("data-funnel-text-" + id, "0");
    }
    return target;
  }
  /** Preserve a mixed inline phrase instead of splitting each text node into a paragraph. */
  copyGroups(items: number[], tag = 'p') {
    const wanted = new Set(items), used = new Set<number>();
    const copies: (Element | null)[] = [];
    for (const n of items) {
      if (used.has(n)) continue;
      const found = this.get(n);
      if (!found) { copies.push(null); continue; }
      const { element } = found;
      const nested = [...this.numbers].filter(([e]) => e === element || element.contains(e)).flatMap(([, ns]) => ns);
      if (element.hasAttribute('data-funnel-text') && !element.matches('a,button,.btn,.btn-v2') &&
          !element.querySelector('svg,img,video,a,button') && nested.length && nested.every(x => wanted.has(x))) {
        const target = element.ownerDocument.createElement(tag);
        target.innerHTML = element.innerHTML;
        for (const a of [...element.attributes]) if (a.name.startsWith('data-funnel-')) target.setAttribute(a.name, a.value);
        nested.forEach(x => used.add(x));
        copies.push(target);
      } else copies.push(this.copy(n, tag));
    }
    return copies;
  }
  sectionItems(role: SectionRole) { return this.map.sections.filter((s) => s.role === role); }
}

/** Kept texts that a composed view does not show. Small labels do not count: our components
 *  have their own stars, "verified" marks and buttons. */
export function missingItems(map: PageMap, html: Document | Element, view: { has(n: number): boolean }, reported: Set<string>) {
  const missing: { n: number; section: number; text: string }[] = [];
  const shown = new Set<string>();
  for (const e of [...html.querySelectorAll("[data-funnel-block],[data-funnel-text]")]) {
    if (e.closest("[data-hidden-template-sample]")) continue;
    for (const id of [e.getAttribute("data-funnel-block"), ...(e.getAttribute("data-funnel-text") || "").split(/\s+/)]) if (id) shown.add(id);
  }
  map.sections.forEach((s, section) => {
    if (isDropped(s.role)) return;
    for (const n of s.items) {
      const key = map.keys[n - 1], text = map.texts[n - 1];
      if (map.kinds[n - 1] !== "text" || text.length < 40 || !view.has(n)) continue;
      const id = base(key).slice(2);
      if (!shown.has(id) && !reported.has(id)) missing.push({ n, section, text });
    }
  });
  return missing;
}

/** Leftover source names of people become their target-market name (never inside a word). */
export function localizePeople(text: string, people: Person[]) {
  for (const { source, target } of [...people].sort((a, b) => b.source.length - a.source.length)) {
    if (!source.trim() || !target.trim() || source === target) continue;
    const name = source.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "(?:\\s|&nbsp;|&#160;)+");
    text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, "gu"), () => target.trim());
  }
  return text;
}
export const peopleIn = (text: string, people: Person[]) => people.filter((p) => localizePeople(text, [p]) !== text);

/** A localized author alias is authoritative even when a cached translation
 * independently chose a different first name in one viewport. */
export function localizeByline(source: string, translated: string, people: Person[]) {
  const plain = source.replace(/<[^>]*>/g, '').trim();
  if (!/^(Av |By |Door |Von |Par |Por )/i.test(plain)) return translated;
  const found = peopleIn(plain, people);
  if (found.length !== 1) return translated;
  return translated.replace(/\b(Av|By|Door|Von|Par|Por)\s+[^<|·]+(?=[|·])/i, (_, prefix) => `${prefix} ${found[0].target} `);
}
