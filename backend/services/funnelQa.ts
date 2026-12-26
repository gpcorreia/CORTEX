// Funnel QA: deterministic checks for the mistakes found in the hand-built funnels
// (Knipora, Inhalis). They only warn: nothing is changed, blocked or sent anywhere.
// - after translation: untranslated text, the competitor's market, people and brand
//   left behind, and translations much shorter than the source (cut or softened);
// - before saving to Funnelish: countdowns with a fixed date that has passed, and
//   images loaded from outside Funnelish.

export interface QaBlock { id: string; source: string; translation?: string }
export interface QaPage { page: string; blocks: QaBlock[] }

const plain = (html: string) =>
  html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const short = (s: string, n = 70) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

const ENGLISH = new Set(("the and you your it is was with for that this my i i'm don't didn't have has just of to " +
  "what does do it's they them their but not are be been can will would at on in a an so me we our").split(" "));
/** Share of common English words, for pages that are not in English. */
export function englishShare(text: string) {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  return words.length ? words.filter((w) => ENGLISH.has(w)).length / words.length : 0;
}

// The competitor's own market, left in copy for another market ("240 Britse specialisten").
const MARKETS: { country: string; locales: RegExp; marker: RegExp }[] = [
  { country: "Reino Unido", locales: /^en-GB$/, marker: /\b(?:UK|U\.K\.|Brit(?:s|se|ish|ain|annique|isch|ánic)\w*|London|Londen|Londres|England|Engeland|Angleterre|NHS)\b|£|\bGBP\b/ },
  { country: "Estados Unidos", locales: /^en-US$/, marker: /\b(?:USA|U\.S\.A?\.|American|Amerikaan\w*|Américain\w*|Amerikanisch\w*|Americano\w*)\b|US\$|\bUSD\b/ },
];

// People named in the source: "Dr Sarah Mitchell", "David Thompson, 57", "— Robert Bennett".
const NAME = "([A-Z][a-zà-ÿ'’-]+)";
const PEOPLE = [
  new RegExp(`\\bDr\\.?\\s+${NAME}\\s+${NAME}`, "g"),
  new RegExp(`\\b${NAME}\\s+${NAME},\\s*\\d{2}\\b`, "g"),
  new RegExp(`[—–-]\\s*(?:(?:Dr|Prof|Mr|Mrs|Ms)\\.?\\s+)?${NAME}\\s+${NAME}\\b`, "g"),
];
function sourceSurnames(texts: string[], keep: string[]) {
  const out = new Set<string>();
  const kept = keep.map((k) => k.toLowerCase());
  for (const t of texts) for (const re of PEOPLE) for (const m of t.matchAll(re)) {
    if (/^(?:Dr|Prof|Mr|Mrs|Ms|By|Door|Von|Par)$/.test(m[1])) continue;
    const last = m[2];
    if (last.length > 2 && !kept.some((k) => k.includes(last.toLowerCase()))) out.add(last);
  }
  return out;
}

export function translationQaNotes(input: {
  locale: string;
  pages: QaPage[];
  /** Approved brand and other words that may stay (never reported as leftovers). */
  keep?: string[];
  sourceBrand?: string;
}): string[] {
  const notes: string[] = [];
  const keep = input.keep ?? [];
  const english = /^en-/.test(input.locale);
  const markets = MARKETS.filter((m) => !m.locales.test(input.locale));
  const surnames = sourceSurnames(input.pages.flatMap((p) => p.blocks.map((b) => plain(b.source))), keep);
  const brand = input.sourceBrand?.trim();
  for (const p of input.pages) for (const b of p.blocks) {
    if (typeof b.translation !== "string") continue;
    const src = plain(b.source), out = plain(b.translation);
    if (!out) continue;
    const where = `${p.page} · bloco ${b.id}`;
    const words = out.split(" ").length;
    if (!english && words >= 6 && englishShare(out) >= 0.3)
      notes.push(`${where}: parece estar por traduzir (inglês): "${short(out)}"`);
    else if (words >= 4 && out === src && /[a-z]/i.test(out))
      notes.push(`${where}: igual ao original, por traduzir: "${short(out)}"`);
    for (const m of markets) {
      const hit = out.match(m.marker);
      if (hit) notes.push(`${where}: referência ao mercado do concorrente (${m.country}): "${hit[0]}" em "${short(out)}"`);
    }
    for (const last of surnames)
      if (new RegExp(`\\b${last}\\b`).test(out))
        notes.push(`${where}: nome do concorrente por localizar ("${last}"): "${short(out)}". Usar o mesmo nome local em todo o funil.`);
    if (brand && brand.length > 2 && new RegExp(`\\b${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(out))
      notes.push(`${where}: marca do concorrente ("${brand}") por substituir.`);
    if (src.length >= 160 && out.length < src.length * 0.55)
      notes.push(`${where}: tradução com ${Math.round((out.length / src.length) * 100)}% do tamanho do original. Confirmar que nada foi cortado nem suavizado.`);
  }
  return [...new Set(notes)];
}

/** Fixed-date countdowns ("new Date('2026-12-11T23:59:59')") that have already ended. */
export function expiredDeadlines(code: string, now = new Date()) {
  const out: string[] = [];
  for (const m of code.matchAll(/new Date\(\s*["'`](\d{4}-\d{2}-\d{2}[^"'`]*)["'`]\s*\)/g)) {
    const t = Date.parse(m[1]);
    if (Number.isFinite(t) && t < now.getTime()) out.push(m[1]);
  }
  return [...new Set(out)];
}

const OWN_IMAGES = /^(?:https?:)?\/\/(?:[\w-]+\.)*funnelish\.com\//i;
/** Checks on the Funnelish config about to be saved (template parts included). */
export function configQaNotes(config: unknown, now = new Date()): string[] {
  const notes: string[] = [];
  const external = new Set<string>();
  const visit = (v: unknown, key = "") => {
    if (typeof v === "string") {
      if (key === "html") {
        for (const d of expiredDeadlines(v, now))
          notes.push(`contador com data fixa já terminada (${d}): a barra esconde-se e a página fica sem urgência. Usar o contador diário.`);
        for (const m of v.matchAll(/<img[^>]+src=["'](https?:\/\/[^"']+)/gi)) if (!OWN_IMAGES.test(m[1])) external.add(m[1]);
        for (const m of v.matchAll(/["'`](https?:\/\/[^"'`\s]+\.(?:jpe?g|png|webp|gif|svg)(?:\?[^"'`\s]*)?)["'`]/gi)) if (!OWN_IMAGES.test(m[1])) external.add(m[1]);
      } else if (key === "url" && /YOUR_STORE|VARIANT_ID/.test(v)) {
        notes.push("bundles Shopify com links de carrinho por preencher (YOUR_STORE / VARIANT_ID): pôr os links da loja e confirmar nomes, preços e fotografias antes de dar tráfego.");
      } else if (key === "image" && /^https?:\/\//.test(v) && !OWN_IMAGES.test(v)) external.add(v);
      return;
    }
    if (Array.isArray(v)) v.forEach((x) => visit(x, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) visit(x, k);
  };
  visit(config);
  for (const url of external)
    notes.push(`imagem fora do Funnelish (${short(url, 90)}): se esse site mudar ou cair, a imagem desaparece. Subir para a galeria.`);
  return [...new Set(notes)];
}

/**
 * Share of the approved page's text blocks (data-funnel-block, desktop view)
 * present anywhere in a converted Funnelish config: native text, FAQ titles,
 * custom code. Checked BEFORE saving: a store-built competitor (Shopify) once
 * reached Funnelish with 3% of its advertorial and 25% of its sales page
 * (Lungs Pills, 2026-12-17), and only the post-save check noticed.
 */
export async function approvedTextCoverage(approvedHtml: string, config: unknown) {
  const { parseHTML } = await import("linkedom");
  const d = parseHTML(approvedHtml).document;
  const root = d.querySelector('[data-visual-layout="desktop"]') || d.body;
  for (const e of [...root.querySelectorAll("style,script,[data-hidden-template-sample]")]) e.remove();
  const decode = (s: string) =>
    s.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
  const norm = (s: string) => decode(s).replace(/\s+/g, "").toLowerCase();
  const strings: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") strings.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(config);
  const haystack = norm(strings.join(" "));
  // Our comment cards drop the city after the name and the quotes around the text (user, 2026-12-25).
  const asCard = (e: Element, t: string) => !e.closest('[data-library-adapted="reviews"]') ? t
    : (t.length <= 40 ? t.split(/\s+[·•|]\s*/)[0] : t).replace(/^[«„“"]\s*|\s*[»”“"]$/gu, "");
  const blocks = [...new Set([...root.querySelectorAll("[data-funnel-block]")].map((e) => asCard(e, (e.textContent || "").replace(/\s+/g, " ").trim())))]
    .filter((t) => t.length > 3);
  const missing = blocks.filter((t) => !haystack.includes(norm(t)));
  return { total: blocks.length, missing, ratio: blocks.length ? 1 - missing.length / blocks.length : 1 };
}
