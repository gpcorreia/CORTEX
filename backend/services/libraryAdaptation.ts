// Competitor sections we already have a component for go into OUR component,
// by code (not left to the AI planner): a comparison <table> becomes the
// Library comparison table, and a grid of customer comments becomes our
// comment cards (funnelish-library/components/reviews). The competitor's own
// text elements are moved into the fields with their translation markers
// (data-funnel-*), so the copy is the competitor's and still gets translated.
// Nothing is invented: a slot without competitor content is hidden.

export interface LibraryAdaptationTrace {
  component: string;
  nodes: string[];
  notes: string[];
}
/** What one view adapted, for the next view of the same page. */
export interface LibraryMemory { features?: Element[] }
type Catalogue = Record<string, { markup?: Record<string, string>; inheritedStyle?: Record<string, Record<string, string>>; viewportWide?: boolean; cards?: number }>;

const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const text = (e: Element) => (e.textContent || "").replace(/\s+/g, " ").trim();
const marked = (e: Element) => e.hasAttribute("data-funnel-block") || e.hasAttribute("data-funnel-text");
const nodeId = (e: Element) => e.getAttribute("data-visual-node")?.replace(/^.*-(v\d+)$/, "$1") || "";
/** Marked elements under `root` that are not inside another marked element. */
const topMarked = (root: Element) =>
  [...root.querySelectorAll("[data-funnel-block],[data-funnel-text]")].filter((e) => {
    for (let p = e.parentElement; p && p !== root; p = p.parentElement) if (marked(p)) return false;
    return true;
  });
const ids = (root: Element) =>
  (marked(root) ? [root] : topMarked(root)).flatMap((e) => [e.getAttribute("data-funnel-block"), ...(e.getAttribute("data-funnel-text") || "").split(/\s+/)]).filter(Boolean) as string[];
/** Move a competitor element's content and translation markers into a field. */
function bind(field: Element, sources: Element[], wrap?: (i: number) => string) {
  field.replaceChildren();
  const doc = field.ownerDocument;
  const one = sources.length === 1 && !wrap;
  for (const [i, source] of sources.entries()) {
    const target = one ? field : doc.createElement(wrap?.(i) || "span");
    target.innerHTML = source.innerHTML;
    for (const a of [...source.attributes]) if (a.name.startsWith("data-funnel-")) target.setAttribute(a.name, a.value);
    // A line break the competitor hid on mobile (class *-desktop) must not glue words.
    for (const br of [...target.querySelectorAll("br")]) br.before(doc.createTextNode(" "));
    if (target !== field) {
      if (i) field.append(doc.createTextNode(" "));
      field.append(target);
    }
  }
}
function hide(e: Element) {
  // Library CSS may force display with !important (Funnelish element wrappers);
  // written as text because the DOM serialiser drops the priority.
  e.setAttribute("style", (e.getAttribute("style") || "").replace(/;?\s*display\s*:[^;]*/gi, "") + ";display:none !important");
  e.setAttribute("data-hidden-template-sample", "true");
}
function instantiate(doc: Document, catalogue: Catalogue, name: string, view: string) {
  const component = catalogue[name];
  if (!component?.markup?.[view]) return null;
  const holder = doc.createElement("div");
  holder.innerHTML = component.markup[view];
  const e = holder.firstElementChild!;
  for (const [key, value] of Object.entries(component.inheritedStyle?.[view] || {}))
    if (["font-family", "color", "text-align"].includes(key)) (e as HTMLElement).style.setProperty(key, value);
  if (component.viewportWide)
    e.setAttribute("style", (e.getAttribute("style") || "") + ";width:100vw;max-width:none;margin-left:calc(50% - 50vw);margin-right:calc(50% - 50vw)");
  return e;
}
/** The element that stands for `e` among its siblings (climbs single-child wrappers). */
function box(e: Element, stop: Element) {
  while (e.parentElement && e.parentElement !== stop && [...e.parentElement.children].filter((c) => c.tagName !== "STYLE").length === 1)
    e = e.parentElement;
  return e;
}
/** Heading (+ short subtitle) right before `e`, within its parent or one level up. */
/** `skip`: boxes without a heading that may sit in between (a rating summary). */
function headingBefore(e: Element, stop: Element, skip = 0) {
  for (let level = e, n = 0; level.parentElement && level !== stop && n < 2; level = level.parentElement, n++) {
    const between: Element[] = [];
    for (let prev = level.previousElementSibling; prev; prev = prev.previousElementSibling) {
      if (prev.tagName === "STYLE" || !text(prev)) continue;
      const heading = prev.matches("h1,h2,h3,h4") ? prev : prev.querySelector("h1,h2,h3,h4");
      if (!heading && between.length < skip && text(prev).length <= 600) {
        between.unshift(prev);
        continue;
      }
      if (!heading || text(prev).length > 400) break;
      const subtitle = [...prev.querySelectorAll("p")].find((p) => !heading.contains(p) && marked(p) && text(p).length < 140);
      return { container: prev, heading, subtitle, between };
    }
  }
  return null;
}

const YES = /^[\s✓✔✅☑]+$/u, NO = /^[\s✗✘✖❌×xX]+$/u, PARTIAL = /^\s*⚠/u;
/** ✓ / ✗ / ⚠ shown in a comparison cell (the cell itself or a leaf inside it). */
function icon(cell: Element | undefined) {
  if (!cell) return null;
  const leaves = cell.children.length ? [...cell.querySelectorAll("*")].filter((e) => !e.children.length) : [cell];
  for (const e of leaves) {
    const t = text(e);
    if (YES.test(t)) return "yes";
    if (NO.test(t)) return "no";
    if (PARTIAL.test(t)) return "partial";
  }
  return null;
}
interface RowList { container: Element; rows: Element[]; header: Element | null; toggle?: Element }
const isToggle = (e: Element) => e.matches("button,a,[role=button]") || /show-?more|toggle|expand/i.test(String(e.className));
/** A <table>, or the same rows as cards (feature + two columns with icons). */
function rowLists(root: Element): RowList[] {
  const lists: RowList[] = [];
  for (const table of [...root.querySelectorAll("table")]) {
    const all = [...table.querySelectorAll("tr")];
    const header = all.find((tr) => tr.querySelector("th")) || null;
    lists.push({ container: table, header, rows: all.filter((tr) => tr !== header && tr.querySelector("td")) });
  }
  const kind = (c: Element) => c.tagName + "." + String(c.className).split(/\s+/)[0];
  for (const e of [...root.querySelectorAll("*")]) {
    if (e.closest("table")) continue;
    const children = [...e.children].filter((c) => c.tagName !== "STYLE");
    // "Show all 8 features ↓" opens rows the capture did not keep: not a row.
    const toggle = children.find(isToggle);
    const rows = children.filter((c) => c !== toggle);
    if (rows.length < 3 || rows.some((r) => kind(r) !== kind(rows[0]))) continue;
    if (rows.every((r) => r.children.length === 3 && icon(r.children[1]) && icon(r.children[2])))
      lists.push({ container: e, header: null, rows, toggle });
  }
  return lists;
}
function comparison(root: Element, catalogue: Catalogue, view: string, trace: LibraryAdaptationTrace[], memory: LibraryMemory) {
  for (const { container, rows, header, toggle } of rowLists(root)) {
    if (!container.isConnected) continue;
    const width = (header || rows[0])?.children.length || 0;
    if (rows.length < 3 || rows.length > 8 || width !== 3) continue;
    const cell = (tr: Element, i: number) => tr.children[i] as Element | undefined;
    const score = (i: number) => rows.filter((tr) => icon(cell(tr, i)) === "yes").length;
    const product = score(2) > score(1) ? 2 : 1, other = product === 1 ? 2 : 1;
    // Only a two-sided comparison where our product wins every row fits the component.
    if (score(product) < rows.length) continue;
    let features = rows.map((tr) => cell(tr, 0)!);
    if (features.some((f) => !marked(f) && !topMarked(f).length)) continue;
    // Mobile cards that show a few rows (e.g. 1, 2, 7, 8) behind "show all": the
    // other view's table has the same rows in full (same competitor text) — use them all.
    const same = (a: Element, b: Element) => ids(a).join() === ids(b).join() || text(a) === text(b);
    if (toggle && memory.features && memory.features.length > features.length && features.every((f) => memory.features!.some((m) => same(f, m))))
      features = memory.features.map((e) => e.cloneNode(true) as Element);
    else memory.features ||= features.map((e) => e.cloneNode(true) as Element);
    const component = instantiate(root.ownerDocument, catalogue, "comparison-table", view);
    if (!component) return;
    const field = (k: string) => component.querySelector(`[data-component-field="${k}"]`);
    const listBox = box(container, root);
    const heading = headingBefore(listBox, root);
    const notes: string[] = [];
    if (toggle) notes.push(`o concorrente mostra aqui só ${rows.length} linhas e esconde as outras atrás de "${text(toggle)}"` + (features.length > rows.length ? `; usadas as ${features.length} linhas da outra vista` : ""));
    if (heading) bind(field("f1")!, [heading.heading]);
    if (heading?.subtitle) bind(field("f2")!, [heading.subtitle]);
    else if (field("f2")) hide(field("f2")!);
    // The alternative's name: its header cell, or the label repeated in every card.
    const common = topMarked(cell(rows[0], other)!).find(
      (e) => !icon(e) && rows.every((r) => topMarked(cell(r, other)!).some((x) => ids(x).join() === ids(e).join())),
    );
    const otherName = header ? cell(header, other) : common;
    if (otherName && text(otherName)) bind(field("f3")!, [otherName]);
    for (let i = 0; i < 8; i++) {
      const f = field("f" + (4 + i));
      if (!f) continue;
      if (features[i]) bind(f, marked(features[i]) ? [features[i]] : topMarked(features[i]));
      else f.replaceChildren(); // finishComparison removes empty rows on both sides
    }
    rows.forEach((tr, i) => {
      const c = cell(tr, other)!;
      if (icon(c) === "partial") notes.push(`linha ${i + 1}: a alternativa tinha "${text(c)}" (parcial) e fica com ✗`);
    });
    const taken = new Set(rows.flatMap((tr) => ids(cell(tr, 0)!)));
    const consumed = [heading?.container, listBox].filter(Boolean) as Element[];
    // The competitor's other layout of the same rows (mobile cards / desktop
    // table): our table covers both views.
    for (const sibling of listBox.parentElement ? [...listBox.parentElement.children] : [])
      if (!consumed.includes(sibling) && [...taken].some((id) => ids(sibling).includes(id))) consumed.push(sibling);
    component.setAttribute("data-library-adapted", "comparison-table");
    consumed[0].before(component);
    trace.push({ component: "comparison-table", nodes: consumed.map(nodeId).filter(Boolean), notes });
    consumed.forEach((e) => e.remove());
  }
}

const SKIP = /^(?:[★☆⭐✓✔·•|\s]+|verified|geverifieerd|verifi(?:ziert|ed buyer|é)|verificad[oa]|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})$/iu;
interface Card { name: Element[]; body: Element[]; photo?: string; video?: Element; placeholder: boolean; signal: boolean }
const REVIEW = /testimon|review|rv-|comment|quote|klant|customer|kunden|avis|opini/i;
function readCard(card: Element): Card | null {
  const parts = topMarked(card).filter((e) => !SKIP.test(text(e)) && !/verif|date|stars?\b|rating/i.test(String(e.className)));
  const stars = topMarked(card).map(text).find((t) => /^[★☆⭐\s]+$/u.test(t));
  // Our cards always show five Trustpilot stars: a lower competitor score does not fit.
  if (stars && (stars.match(/★|⭐/gu) || []).length < 5) return null;
  const hinted = (re: RegExp) => parts.filter((e) => re.test(String(e.className)) || e.tagName === "CITE");
  let name = hinted(/name|author|attribution|reviewer|customer|cite/i);
  const long = parts.filter((e) => text(e).length >= 40 && !name.includes(e));
  if (!name.length) name = parts.filter((e) => !long.includes(e) && text(e).length <= 60 && !e.matches("h1,h2,h3,h4,h5,h6,strong") && !/topic|title|headline/i.test(String(e.className))).slice(-1);
  if (name.length !== 1 || !long.length) return null;
  const body = parts.filter((e) => !name.includes(e));
  const images = [...card.querySelectorAll("img")];
  const image = images.find((i) => (i.getAttribute("src") || "").length && !(i.getAttribute("src") || "").startsWith("data:"));
  const signal =
    REVIEW.test(String(card.className)) ||
    Boolean(card.querySelector("blockquote")) ||
    Boolean(stars) ||
    body.some((e) => /^["“”„«‹'‘]/.test(text(e)));
  return {
    name,
    body,
    photo: image?.getAttribute("src") || undefined,
    video: card.querySelector("video") || undefined,
    placeholder: !image && images.length > 0,
    signal,
  };
}
function reviews(root: Element, catalogue: Catalogue, view: string, flags: string[], trace: LibraryAdaptationTrace[]) {
  const capacity = catalogue.reviews?.cards || 0;
  if (!capacity) return;
  for (const grid of [...root.querySelectorAll("*")]) {
    if (!grid.isConnected) continue;
    const cards = [...grid.children].filter((c) => c.tagName !== "STYLE" && c.tagName !== "SCRIPT");
    if (cards.length < 2 || cards.length > capacity) continue;
    const kind = (c: Element) => c.tagName + "." + String(c.className).split(/\s+/)[0];
    if (cards.some((c) => kind(c) !== kind(cards[0]))) continue;
    const read = cards.map(readCard);
    // Only customer comments (review/testimonial cards, quotes or stars): a grid
    // of guarantee or benefit cards also has a short title and a text.
    if (read.some((c) => !c) || !(REVIEW.test(String(grid.className)) || read.every((c) => c!.signal))) continue;
    const component = instantiate(root.ownerDocument, catalogue, "reviews", view);
    if (!component) return;
    const field = (k: string) => component.querySelector(`[data-component-field="${k}"]`);
    const image = (k: number) => component.querySelector(`img[data-component-image="i${k}"]`);
    const gridBox = box(grid, root);
    const heading = headingBefore(gridBox, root, 2);
    const notes: string[] = [];
    // Summary between the heading and the cards (score, "Based on N reviews").
    const summary: Element[] = [];
    if (heading) {
      for (const e of heading.between) {
        const parts = topMarked(e).filter((x) => /\d[.,]\d|\d{2,}/.test(text(x)) && !/^\(?[\d.,\s]+\)?$/.test(text(x)) || /^\d[.,]\d$/.test(text(x)));
        const score = parts.filter((x) => /^\d[.,]\d$/.test(text(x)));
        const count = parts.filter((x) => /\d[\d.,]*\d/.test(text(x)) && /[a-z]{3}/i.test(text(x)));
        summary.push(...score.slice(0, 1), ...count.slice(0, 1));
        if (e.querySelector("[class*=bar]")) notes.push("a distribuição de estrelas (barras) do concorrente não tem lugar nos nossos cartões");
      }
      bind(field("f1")!, [heading.heading]);
    } else hide(field("f1")!.closest("h3") || field("f1")!);
    if (summary.length) bind(field("f2")!, summary);
    else hide(field("f2")!.closest("h2") || field("f2")!);
    const boxes = [...component.querySelectorAll(".el-615211 > .container-box")];
    // One frame for every card (the first card's photo size: 345×313 in Veloma).
    const first = image(0)!;
    const w = parseFloat(first.getAttribute("width") || ""), h = parseFloat(first.getAttribute("height") || "");
    read.forEach((card, k) => {
      bind(field("f" + (3 + 2 * k))!, card!.name);
      bind(field("f" + (4 + 2 * k))!, card!.body, (i) => (i === 0 && card!.body.length > 1 ? "strong" : "span"));
      const body = field("f" + (4 + 2 * k))!;
      if (card!.body.length > 1) body.querySelector("strong")?.after(body.ownerDocument.createElement("br"));
      const photo = image(2 * k)!;
      // Photos and videos take the frame of our card photo (cropped), so cards line up.
      const frame = (e: Element) =>
        e.setAttribute(
          "style",
          (e.getAttribute("style") || "") +
            ";width:100% !important;height:auto !important;display:block;object-fit:cover" +
            (w && h ? `;aspect-ratio:${w} / ${h} !important` : ""),
        );
      if (card!.photo) {
        photo.setAttribute("src", card!.photo);
        frame(photo);
      } else if (card!.video) {
        // Video testimonials keep their video where our card shows the photo.
        frame(card!.video);
        photo.replaceWith(card!.video);
      } else {
        hide(photo.closest(".element-wrapper") || photo);
        // Without a photo the card starts at its name, not under an empty frame.
        if (card!.placeholder) notes.push(`cartão ${k + 1}: a foto do concorrente não foi capturada (só o marcador de carregamento lento)`);
      }
      const flag = image(2 * k + 1)!;
      if (flags.length) flag.setAttribute("src", "project:" + flags[k % flags.length]);
      else hide(flag.closest(".element-wrapper") || flag);
    });
    // One row of cards: more than three slide sideways (a carousel) instead of
    // stacking rows that push the page content far down. Section 5 then reads
    // a single card container too.
    const rows = [...component.querySelectorAll(".el-615211")];
    const track = rows[0];
    boxes.slice(0, read.length).forEach((b) => b.parentElement !== track && track.appendChild(b));
    boxes.slice(read.length).forEach((b) => b.remove());
    rows.slice(1).forEach((row) => (row.closest(".element-wrapper") || row).remove());
    if (read.length < 3) track.setAttribute("data-partial-row", "");
    if (read.length > 3) {
      track.setAttribute("data-review-carousel", "");
      const style = component.ownerDocument.createElement("style");
      style.textContent = reviewsCarouselCss("[data-review-carousel]");
      component.prepend(style);
    }
    const consumed = [heading?.container, ...(heading?.between || []), gridBox].filter(Boolean) as Element[];
    // Slider dots/arrows of the competitor's carousel mean nothing without it.
    for (let e = gridBox.nextElementSibling; e; e = e.nextElementSibling)
      if (/dot|pagination|arrow|nav|control/i.test(String(e.className)) && !topMarked(e).length && !marked(e)) consumed.push(e);
    component.setAttribute("data-library-adapted", "reviews");
    consumed[0].before(component);
    trace.push({ component: "reviews", nodes: consumed.map(nodeId).filter(Boolean), notes });
    consumed.forEach((e) => e.remove());
  }
}

/** Review cards in one sliding row: three and a peek of the fourth on desktop,
 *  one and a peek on mobile. CSS only (no script), also used in Funnelish. */
export function reviewsCarouselCss(selector: string) {
  return `${selector}{display:flex!important;flex-direction:row!important;flex-wrap:nowrap!important;justify-content:flex-start!important;align-items:stretch!important;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;gap:16px;padding:4px 2px 14px;scrollbar-width:thin}` +
    `${selector}>.container-box{flex:0 0 calc((100% - 32px) / 3.2)!important;width:auto!important;max-width:none!important;min-width:0;scroll-snap-align:start}` +
    `@media (max-width:767px){${selector}>.container-box{flex-basis:84%!important}}`;
}

/** Runs on the competitor body (sales page) before the AI plan is applied. */
export function adaptLibraryComponents(root: Element, catalogue: Catalogue, view: string, flags: string[] = [], memory: LibraryMemory = {}) {
  const trace: LibraryAdaptationTrace[] = [];
  comparison(root, catalogue, view, trace, memory);
  reviews(root, catalogue, view, flags, trace);
  return trace;
}
/** AI operations whose competitor nodes were already turned into our components. */
export function withoutConsumed<T extends { nodes: Record<string, string[]> }>(operations: T[], root: Element, view: string) {
  return operations.filter((op) =>
    (op.nodes[view] || []).every((id) => {
      const e = root.querySelector(`[data-visual-node$="-${id}"]`);
      return e && !e.closest("[data-library-adapted]") && !e.querySelector("[data-library-adapted]");
    }),
  );
}
