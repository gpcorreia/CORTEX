// Competitor sections we already have a component for go into OUR component,
// by code (not left to the AI planner): a comparison <table> becomes the
// Library comparison table, and a grid of customer comments becomes our
// comment cards (funnelish-library/components/reviews). The competitor's own
// text elements are moved into the fields with their translation markers
// (data-funnel-*), so the copy is the competitor's and still gets translated.
// Nothing is invented: a slot without competitor content is hidden.
import { MappedView, type PageMap } from './pageMap.js';
import type { VisualSnapshot } from './originalCapture.js';
import { parseHTML } from 'linkedom';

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
  if (name === 'reviews') {
    // Inside a competitor flex container, the default automatic minimum can
    // force the whole component wider than the phone's content column.
    (e as HTMLElement).style.minWidth = '0';
    (e as HTMLElement).style.width = '100%';
    (e as HTMLElement).style.maxWidth = '100%';
  }
  for (const [key, value] of Object.entries(component.inheritedStyle?.[view] || {}))
    // The comparison table aligns its own rows (left on desktop, centred on phones).
    if (["font-family", "color", "text-align"].includes(key) && !(name === "comparison-table" && key === "text-align")) (e as HTMLElement).style.setProperty(key, value);
  // Its own base alignment: a centred competitor container would otherwise centre
  // the desktop rows that wrap; the template centres header and phone rows itself.
  if (name === "comparison-table") (e as HTMLElement).style.setProperty("text-align", "left");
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
  return `${selector}{display:flex!important;flex-direction:row!important;flex-wrap:nowrap!important;width:100%!important;max-width:100%!important;min-width:0!important;box-sizing:border-box;justify-content:flex-start!important;align-items:stretch!important;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;gap:16px;padding:4px 2px 14px;scrollbar-width:thin}` +
    `${selector}>.container-box{flex:0 0 calc((100% - 32px) / 3.2)!important;width:auto!important;max-width:none!important;min-width:0;scroll-snap-align:start}` +
    `@media (max-width:767px){${selector}>.container-box{flex-basis:84%!important}}`;
}

/** Use the agent's semantic assignments, not competitor classes, to populate
 * the actual Library reviews component. All cards/texts/photos stay paired. */
export function adaptMappedReviews(root: Element, map: PageMap, snapshot: VisualSnapshot, catalogue: Catalogue, view: string, flags: string[] = []) {
  const mapped = new MappedView(map, root, snapshot);
  for (const section of map.sections.filter(s => s.role === 'reviews')) {
    // Shared rating pictures may also occur above the section. Its editorial
    // title/text, rather than a reused image, determines where reviews belong.
    const anchor = mapped.start(new Set(section.items), section.title);
    if (!anchor) throw Error(`Comentários sem origem: ${section.name}`);
    const components: Element[] = [];
    const capacity = catalogue.reviews?.cards || 0;
    if (!capacity) throw Error('Componente reviews da Library indisponível.');
    // Review scores/counts may be printed in an image rather than text. Keep
    // the source summary before the cards; do not mistake customer photos for it.
    const firstReview = Math.min(...section.reviews.flatMap(r => [r.photo, r.name, ...r.texts]).filter(n => n > 0));
    const summaryImages: Element[] = [], seenSummaryImages = new Set<string>();
    for (const n of section.items) {
      if (n >= firstReview || !map.keys[n - 1]?.startsWith('i:')) continue;
      const source = mapped.get(n)?.element;
      const key = map.keys[n - 1].slice(0, map.keys[n - 1].lastIndexOf('#'));
      if (!source || seenSummaryImages.has(key)) continue;
      seenSummaryImages.add(key);
      const copy = source.cloneNode(true) as Element;
      copy.removeAttribute('data-visual-node');
      copy.setAttribute('data-review-summary-image', '');
      copy.setAttribute('style', 'display:block;width:100%;max-width:480px;height:auto;margin:8px auto');
      summaryImages.push(copy);
    }
    for (let offset=0; offset<section.reviews.length; offset+=capacity) {
      const component = instantiate(root.ownerDocument,catalogue,'reviews',view);
      if (!component) throw Error('Markup reviews da Library indisponível.');
      const field = (n:number) => component.querySelector(`[data-component-field="f${n}"]`)!;
      const image = (n:number) => component.querySelector(`img[data-component-image="i${n}"]`)!;
      const title = mapped.copy(section.title);
      const summary = [...new Set([section.subtitle, ...(section.texts || [])])]
        .filter(n => n > 0 && n !== section.title)
        .map(n => mapped.copy(n)).filter((e): e is HTMLElement => Boolean(e));
      if (title && offset===0) bind(field(1),[title]); else hide(field(1));
      if (offset===0 && (summary.length || summaryImages.length || (section.rating && section.reviewCount))) {
        if (summary.length) bind(field(2),summary); else field(2).replaceChildren();
        if (section.rating && section.reviewCount) {
          const proof = root.ownerDocument.createElement('span');
          proof.setAttribute('data-review-summary-proof', '');
          proof.setAttribute('style', 'display:block;font-size:18px!important;line-height:1.5!important;font-weight:600');
          const rating = /\/\s*5$/.test(section.rating) ? section.rating : section.rating + '/5';
          proof.textContent = rating + ' · ' + section.reviewCount;
          field(2).append(proof);
        } else for (const image of summaryImages) field(2).append(image.cloneNode(true));
      } else hide(field(2));
      const cards = [...component.querySelectorAll('.el-615211 > .container-box')];
      section.reviews.slice(offset,offset+capacity).forEach((review,k)=>{
        const name = mapped.copy(review.name);
        if (name) bind(field(3+2*k),[name]);
        else field(3+2*k).textContent=review.nameText;
        const texts=review.texts.map(n=>mapped.copy(n)).filter((e):e is HTMLElement=>Boolean(e));
        if(texts.length!==review.texts.length) throw Error(`Texto de comentário em falta: ${section.name}`);
        bind(field(4+2*k),texts,i=>i===0&&texts.length>1?'strong':'span');
        // Keep the source's verification/date line, even when it was not
        // classified as the review body by the semantic reader.
        const index=offset+k;
        const start=Math.min(...[review.photo,review.name,...review.texts].filter(n=>n>0));
        const next=section.reviews[index+1];
        const end=next?Math.min(...[next.photo,next.name,...next.texts].filter(n=>n>0)):Infinity;
        for(const n of section.items.filter(n=>n>=start&&n<end&&(map.kinds?.[n-1]==='text'||map.keys[n-1]?.startsWith('t:'))&&n!==review.name&&!review.texts.includes(n))){
          const meta=mapped.copy(n,'span');
          if(meta){meta.setAttribute('data-review-source-meta','');meta.setAttribute('style','display:block;font-size:12px;line-height:1.4;margin-top:8px');field(4+2*k).append(meta);}
        }
        const photo=mapped.get(review.photo)?.element;
        if(photo){image(2*k).setAttribute('src',photo.getAttribute('src')||'');image(2*k).removeAttribute('srcset');}
        else hide(image(2*k).closest('.element-wrapper')||image(2*k));
        if(flags.length) image(2*k+1).setAttribute('src','project:'+flags[(offset+k)%flags.length]);
        else hide(image(2*k+1));
        cards[k]?.setAttribute('data-review-source',String(offset+k));
      });
      const count=Math.min(capacity,section.reviews.length-offset);
      const rows=[...component.querySelectorAll('.el-615211')],track=rows[0];
      cards.slice(0,count).forEach(card=>track.append(card));cards.slice(count).forEach(card=>card.remove());
      rows.slice(1).forEach(row=>(row.closest('.element-wrapper')||row).remove());
      if (count > 3) {
        track.setAttribute('data-review-carousel', '');
        const style = component.ownerDocument.createElement('style');
        style.textContent = reviewsCarouselCss('[data-review-carousel]');
        component.prepend(style);
      }
      component.setAttribute('data-library-adapted','reviews');
      components.push(component);
    }
    // Insert at its actual position, before cutting source nodes. A source
    // wrapper may contain unrelated FAQ/CTA content, so never remove it whole.
    const marker=root.ownerDocument.createComment('library-reviews');
    anchor.before(marker);
    const consumed=new Set(section.items);mapped.cut(n=>consumed.has(n));
    marker.replaceWith(...components);
  }
}

/** Runs on the competitor body (sales page) before the AI plan is applied. */
export function adaptLibraryComponents(root: Element, catalogue: Catalogue, view: string, flags: string[] = [], memory: LibraryMemory = {}) {
  const trace: LibraryAdaptationTrace[] = [];
  comparison(root, catalogue, view, trace, memory);
  reviews(root, catalogue, view, flags, trace);
  return trace;
}

/** A mapped comparison goes into OUR comparison-table (user rule, repeated on
 * Ear Cleaner / Aurelo 2026-12-23): the alternatives become one card named after
 * all of them ("Andere merken / Andere oplossingen") with crosses, the product card
 * gets the checks, whatever ✓ the competitor gave an alternative. The generic
 * shared-row table is only the fallback when the component cannot hold the rows. */
export function adaptMappedCommerce(root: Element, map: PageMap, snapshot: VisualSnapshot, product: { productName: string; logo: string; colour: string }, catalogue: Catalogue = {}, view = 'desktop') {
  for (const section of map.sections) {
    const mapped = new MappedView(map, root, snapshot);
    const anchor = mapped.start(new Set(section.items));
    if (!anchor) continue;
    const doc = root.ownerDocument;
    let replacement: Element | undefined;
    if (section.role === 'comparison') {
      replacement = mappedRowComparison(doc, mapped, section, root, catalogue, view, map);
      const candidates = [anchor, ...anchor.querySelectorAll('*')];
      for (const candidate of candidates) {
        if (replacement) break;
        const columns = [...candidate.children].filter(e => !e.matches('style,script'));
        if (columns.length < 3 || columns.length > 6) continue;
        const featureIndex = columns.findIndex(c => topMarked(c).filter(e => text(e).length > 8).length >= 3);
        if (featureIndex < 0) continue;
        const features = topMarked(columns[featureIndex]).filter(e => text(e).length > 8);
        const others = columns.filter((_, i) => i !== featureIndex);
        if (!others.every(c => !topMarked(c).some(e => text(e)) && c.querySelectorAll('img').length >= features.length && c.querySelectorAll('img').length <= features.length + 1)) continue;
        const header = candidates.find(e => {
          const kids = [...e.children].filter(c => !c.matches('style,script'));
          return kids.length === columns.length && e !== candidate && !e.contains(candidate) && !candidate.contains(e) && kids.every(c => topMarked(c).length <= 2 && !c.querySelector('img'));
        });
        const library = libraryComparison(doc, mapped, section, root, catalogue, view, columns, others, features, header);
        if (library) { replacement = library; break; }
        const component = doc.createElement('section');
        component.setAttribute('data-mapped-comparison', '');
        const style = doc.createElement('style');
        style.textContent = '[data-mapped-comparison]{width:100%;min-width:0;padding:24px 10px;box-sizing:border-box;font-family:Poppins,sans-serif}[data-mapped-comparison] table{width:100%;border-collapse:collapse;table-layout:fixed}[data-mapped-comparison] th,[data-mapped-comparison] td{border:1px solid #ddd;padding:12px 6px;vertical-align:middle;overflow-wrap:normal;word-break:normal}[data-mapped-comparison] th{font-size:14px;text-align:center}[data-mapped-comparison] td{font-size:18px;text-align:center}[data-mapped-comparison] td:first-child{text-align:left}[data-mapped-comparison] img{max-width:100%;width:26px;height:26px;object-fit:contain}[data-mapped-comparison] th img{width:100px;height:40px}[data-mapped-comparison] h2{font-size:26px;line-height:1.2;text-align:center}@media(max-width:767px){[data-mapped-comparison] td{font-size:14px;line-height:1.35}[data-mapped-comparison] th{font-size:12px}[data-mapped-comparison] th,[data-mapped-comparison] td{padding:10px 4px}}';
        component.append(style);
        for (const item of [...new Set([section.subtitle, section.title])].filter(Boolean)) { const copy = mapped.copy(item, 'h2'); if (copy) component.append(copy); }
        const table = doc.createElement('table'), head = doc.createElement('thead'), tr = doc.createElement('tr');
        const ordered = [columns[featureIndex], ...others];
        for (const [i, column] of ordered.entries()) {
          const th = doc.createElement('th'); th.setAttribute('scope', 'col');
          th.setAttribute('style', `width:${i ? 54 / others.length : 46}%`);
          const images = [...column.querySelectorAll('img')];
          if (i && images.length > features.length) {
            const image = doc.createElement('img'); image.setAttribute('src', product.logo ? 'project:' + product.logo : images[0].getAttribute('src') || ''); image.setAttribute('alt', product.logo ? product.productName : images[0].getAttribute('alt') || ''); th.append(image);
            if (product.logo) th.setAttribute('style', th.getAttribute('style') + ';border-bottom:3px solid ' + product.colour);
          } else if (i && header) {
            const slot = [...header.children].filter(e => !e.matches('style,script'))[columns.indexOf(column)];
            if (slot) bind(th, topMarked(slot));
          }
          tr.append(th);
        }
        head.append(tr); table.append(head);
        const body = doc.createElement('tbody');
        features.forEach((feature, row) => {
          const line = doc.createElement('tr'), label = doc.createElement('td'); bind(label, [feature]); line.append(label);
          for (const column of others) {
            const images = [...column.querySelectorAll('img')], cell = doc.createElement('td');
            const image = images[images.length - features.length + row].cloneNode(true) as Element;
            for (const attr of [...image.attributes]) if (!['src', 'alt', 'data-funnel-media'].includes(attr.name)) image.removeAttribute(attr.name);
            cell.append(image); line.append(cell);
          }
          body.append(line);
        });
        table.append(body); component.append(table); replacement = component; break;
      }
    } else if (section.role === 'other') {
      const entries = section.items;
      const pairs = entries.length >= 4 && entries.length <= 12 && entries.length % 2 === 0 && entries.every((n, i) => map.kinds[n - 1] === (i % 2 ? 'text' : 'image'));
      if (pairs && section.texts.every(n => map.texts[n - 1].length <= 100)) {
        const component = doc.createElement('div'); component.setAttribute('data-mapped-badges', '');
        const style = doc.createElement('style'); style.textContent = '[data-mapped-badges]{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px;width:100%;box-sizing:border-box;padding:20px 10px}[data-mapped-badges]>div{text-align:center;min-width:0;font:18px/1.35 Poppins,sans-serif;overflow-wrap:normal;word-break:normal}[data-mapped-badges] img{max-width:100%;width:auto;height:50px;object-fit:contain}[data-mapped-badges] p{margin:10px 0}@media(max-width:767px){[data-mapped-badges]{grid-template-columns:repeat(2,minmax(0,1fr))}}'; component.append(style);
        for (let i = 0; i < entries.length; i += 2) {
          const item = doc.createElement('div'), image = mapped.get(entries[i])?.element, copy = mapped.copy(entries[i + 1], 'p');
          if (image?.tagName !== 'IMG' || !copy) throw Error('Selo do mapa sem imagem ou texto.');
          item.append(image.cloneNode(true), copy); component.append(item);
        }
        replacement = component;
      }
    }
    if (replacement) {
      const marker = doc.createComment('mapped-commerce'); anchor.before(marker);
      const consumed = new Set(section.items); mapped.cut(n => consumed.has(n)); marker.replaceWith(replacement);
    }
  }
}

/** A comparison can be built as repeated label/check/cross rows rather than
 * independent columns. The semantic item order supplies the same Library fields. */
function mappedRowComparison(doc: Document, mapped: MappedView, section: PageMap['sections'][number], root: Element, catalogue: Catalogue, view: string, map: PageMap) {
  const rows: number[] = [];
  for (let i=0;i<section.items.length;i++) {
    const n=section.items[i];
    if (map.kinds[n-1]!=='text'||n===section.title||n===section.subtitle) continue;
    let pictures=0;
    for(let j=i+1;j<section.items.length&&map.kinds[section.items[j]-1]==='image';j++)pictures++;
    if(pictures>=2&&pictures<=5)rows.push(n);
  }
  if(rows.length<3||rows.length>8)return;
  const component=instantiate(doc,catalogue,'comparison-table',view);
  if(!component)return;
  const field=(n:number)=>component.querySelector(`[data-component-field="f${n}"]`)!;
  const order=new Map([...root.querySelectorAll('*')].map((e,i)=>[e,i]));
  const headings=[...new Set([section.title,section.subtitle])].filter(n=>n&&mapped.get(n)).sort((a,b)=>(order.get(mapped.get(a)!.element)??0)-(order.get(mapped.get(b)!.element)??0));
  for(let i=0;i<2;i++){const copy=mapped.copy(headings[i]);if(copy)bind(field(i+1),[copy]);else hide(field(i+1));}
  const names=section.items.filter(n=>n<rows[0]&&map.kinds[n-1]==='text'&&!headings.includes(n)).map(n=>mapped.copy(n)).filter((e):e is HTMLElement=>Boolean(e));
  if(names.length)bind(field(3),names);else hide(field(3));
  for(let i=0;i<8;i++){const target=component.querySelector(`[data-component-field="f${4+i}"]`);if(!target)continue;const copy=rows[i]&&mapped.copy(rows[i]);if(copy)bind(target,[copy]);else target.replaceChildren();}
  component.setAttribute('data-library-adapted','comparison-table');
  return component;
}

function libraryComparison(doc: Document, mapped: MappedView, section: PageMap['sections'][number], root: Element, catalogue: Catalogue, view: string,
  columns: Element[], others: Element[], features: Element[], header: Element | undefined) {
  if (features.length < 3 || features.length > 8) return null;
  // The product's column carries one extra picture (its logo above the icons).
  const alternatives = others.filter(c => c.querySelectorAll('img').length === features.length);
  if (alternatives.length !== others.length - 1) return null;
  const component = instantiate(doc, catalogue, 'comparison-table', view);
  if (!component) return null;
  const field = (k: string) => component.querySelector(`[data-component-field="${k}"]`)!;
  const order = new Map([...root.querySelectorAll('*')].map((e, i) => [e, i]));
  const headings = [...new Set([section.subtitle, section.title])].filter(n => n && mapped.get(n))
    .sort((a, b) => (order.get(mapped.get(a)!.element) ?? 0) - (order.get(mapped.get(b)!.element) ?? 0))
    .map(n => mapped.copy(n, 'span')).filter(Boolean) as Element[];
  if (headings[0]) bind(field('f1'), [headings[0]]); else hide(field('f1'));
  if (headings[1]) bind(field('f2'), [headings[1]]); else hide(field('f2'));
  const slots = header ? [...header.children].filter(e => !e.matches('style,script')) : [];
  const names = alternatives.map(c => slots[columns.indexOf(c)]).filter(Boolean).map(slot => topMarked(slot)).filter(list => list.length);
  const name = field('f3');
  name.replaceChildren();
  names.forEach((list, i) => { const part = doc.createElement('span'); bind(part, list); if (i) name.append(doc.createTextNode(' / ')); name.append(part); });
  if (!names.length) hide(name);
  for (let i = 0; i < 8; i++) {
    const f = component.querySelector(`[data-component-field="f${4 + i}"]`);
    if (!f) continue;
    if (features[i]) bind(f, [features[i]]);
    else f.replaceChildren(); // finishComparison removes empty rows on both sides
  }
  component.setAttribute('data-library-adapted', 'comparison-table');
  return component;
}

/** Change only the two monetary amounts of a mapped single-unit final offer,
 * after translation, so the existing text cache remains reusable. */
export function applyMappedOfferPrices(html: string, map: PageMap, product: { price?: string; compareAtPrice?: string }) {
  if (!product.price || !product.compareAtPrice) return html;
  const d = parseHTML(html).document;
  for (const section of map.sections.filter(s => s.role === 'offer')) {
    const prices = section.items.map(n => ({ n, value: map.texts[n - 1]?.match(/(?:[€£$]\s*)?\d+(?:[.,]\d{2})(?:\s*[€£$])?/g) ?? [] })).filter(x => x.value.length === 1 && /[€£$]/.test(map.texts[x.n - 1]));
    if (prices.length !== 2) continue;
    prices.sort((a, b) => Number(a.value[0]!.replace(/[^\d.,]/g, '').replace(',', '.')) - Number(b.value[0]!.replace(/[^\d.,]/g, '').replace(',', '.')));
    for (const [i, { n }] of prices.entries()) {
      const id = map.keys[n - 1].slice(2, map.keys[n - 1].lastIndexOf('#'));
      for (const e of d.querySelectorAll(`[data-funnel-block="${id}"],[data-funnel-text~="${id}"]`)) {
        const visit = (node: any) => { if (node.nodeType === 3) node.nodeValue = node.nodeValue.replace(/[€£$]\s*\d[\d.,]*|\d[\d.,]*\s*[€£$]/g, i ? product.compareAtPrice : product.price); else for (const child of node.childNodes ?? []) visit(child); };
        visit(e);
      }
    }
  }
  return d.toString();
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
