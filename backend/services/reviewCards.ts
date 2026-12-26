// The comment cards as the user keeps them in Funnelish (Towella, 2026-12-25): the photo fills
// the card from side to side, only the person's name (no city), no quotes around the text and
// the verified line centred below it. buildReviews (section 5) already sends them like this;
// here the approved page and its preview get the same look. Running it twice changes nothing.
import { parseHTML } from "linkedom";

const OPEN = /^\s*["«„“”‘]\s*/u, CLOSE = /\s*["»“”’]\s*$/u;

function textNodes(root: Element) {
  const found: Text[] = [];
  const walk = (n: any) => {
    if (n.nodeType === 3) { if (n.textContent.trim()) found.push(n); }
    else if (!n.hasAttribute?.("data-review-source-meta")) for (const c of [...n.childNodes]) walk(c);
  };
  walk(root);
  return found;
}
/** Later declarations win, so a property set here replaces the one the element had. */
function css(e: Element | null | undefined, values: Record<string, string>) {
  if (!e) return;
  const own = (e.getAttribute("style") || "").split(";").map((d) => d.trim()).filter((d) => d && !(d.split(":")[0].trim().toLowerCase() in values));
  e.setAttribute("style", [...own, ...Object.entries(values).map(([k, v]) => `${k}:${v} !important`)].join(";"));
}

/** "Lise V. · Oslo" → "Lise V." (the separator and the city may be in elements of their own). */
function onlyName(field: Element) {
  let cut = false;
  for (const [i, t] of textNodes(field).entries()) {
    if (cut) { t.textContent = ""; continue; }
    const text = t.textContent!, at = text.search(i ? /\s*[·•|]/ : /\s+[·•|]/);
    if (at >= 0) { t.textContent = text.slice(0, at); cut = true; }
  }
  for (const e of [...field.querySelectorAll("*")].reverse()) {
    if (!e.textContent!.trim() && !e.querySelector("img")) e.remove();
    else if (/font-size/.test(e.getAttribute("style") || "")) css(e, { "font-size": "12px" });
  }
}
/** Only the pair around the whole comment goes; quotes inside it stay. */
function unquote(field: Element) {
  const texts = textNodes(field), first = texts[0], last = texts.at(-1);
  if (!first || !OPEN.test(first.textContent!) || !CLOSE.test(last!.textContent!)) return;
  first.textContent = first.textContent!.replace(OPEN, "");
  last!.textContent = last!.textContent!.replace(CLOSE, "");
}

export function withReviewCards(html: string) {
  if (!html.includes('data-library-adapted="reviews"')) return html;
  const { document } = parseHTML(html);
  for (const card of document.querySelectorAll('[data-library-adapted="reviews"] .el-615211 > .container-box')) {
    const name = card.querySelector('[data-component-field^="f"]');
    const n = Number(name?.getAttribute("data-component-field")?.slice(1));
    if (!name || !n) continue;
    onlyName(name);
    const text = card.querySelector(`[data-component-field="f${n + 1}"]`);
    // The first template card also had its own margins: same frame for every card.
    const phone = card.closest("[data-visual-layout]")?.getAttribute("data-visual-layout") === "mobile";
    const frame = card.querySelector(".container");
    if (frame && !frame.closest("[data-review-carousel]")) css(frame, { margin: phone ? "0 0 20px" : "0 10px 10px 0" });
    if (text) {
      const block = text.closest('[class*="el-"]');
      if (block !== card && card.contains(block)) {
        for (let e: Element | null = text; e && e !== block; e = e.parentElement) css(e, { margin: "0", padding: "0" });
        css(block, { margin: "10px 16px 0", padding: "0 0 14px" });
      }
      unquote(text);
      for (const meta of text.querySelectorAll("[data-review-source-meta]")) css(meta, { "text-align": "center", "margin-top": "22px" });
    }
    // The template's first card had a fixed 345×313 photo, with white at its sides.
    const photo = card.querySelector(`img[data-component-image="i${n - 3}"]`) ?? card.querySelector("video");
    if (!photo) continue;
    photo.removeAttribute("width");
    photo.removeAttribute("height");
    css(photo, { display: "block", width: "100%", "max-width": "none", height: "340px", "aspect-ratio": "auto", "object-fit": "cover", margin: "0" });
    for (let e = photo.parentElement; e && !e.classList.contains("element-wrapper") && e !== card; e = e.parentElement) css(e, { display: "block", width: "100%", margin: "0", padding: "0" });
  }
  return document.toString();
}
