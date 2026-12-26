// "Today's date" in the competitor's copy ("50% korting … maar alleen tot en met
// 22 december 2026!"). The competitor fills it with a script on every visit; the
// capture freezes it on the download day, so a few days later the approved page
// announces an offer that has already ended (Ear Cleaner / Aurelo, 2026-12-24).
// The date stays the competitor's text (translated as usual) and a small script of
// ours replaces it with the visitor's date, in the market's language, locally and
// in Funnelish (a custom-code block: Funnelish runs scripts there, as in our template).
import path from "node:path";
import { createHash } from "node:crypto";
import { parseHTML } from "linkedom";

const SCRIPT_ATTR = "data-dynamic-date-script";
/** Classes a competitor uses for the element its date script fills. */
const TODAY_CLASS = /(?:date|datum|fecha|data)[-_]?(?:aujourd|today|hoy|heute|vandaag|oggi|hoje|current|now|jour)|(?:aujourd|today|current)[-_]?(?:hui[-_]?)?date/i;

/** The download moment, from the capture archive folder (2026-12-22T18-04-42-089Z-…). */
export function captureDate(archive?: string) {
  const m = archive && path.basename(archive).match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/);
  if (!m) return undefined;
  const d = new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`);
  return Number.isFinite(d.getTime()) ? d : undefined;
}

const formats = { full: { day: "numeric", month: "long", year: "numeric" }, short: { day: "numeric", month: "long" } } as const;
type Format = keyof typeof formats;
const fmt = (locale: string, f: Format, d: Date) => new Intl.DateTimeFormat(locale, formats[f]).format(d);

/** Frozen dates: the capture day (±1 day for time zones) written in the page
 *  language, plus any text of an element classed as "today's date". */
function frozen(doc: Document, locale: string, captured?: Date) {
  const found = new Map<string, Format>();
  const days = captured ? [-1, 0, 1].map((n) => new Date(captured.getTime() + n * 864e5)) : [];
  const body = doc.body?.textContent || "";
  for (const day of days)
    for (const f of ["full", "short"] as Format[]) {
      const text = fmt(locale, f, day);
      // The short form is also part of the full one: count it only on its own.
      if (body.includes(text) && ![...found.keys()].some((k) => k.includes(text))) found.set(text, f);
    }
  for (const e of doc.querySelectorAll("[class]")) {
    if (!TODAY_CLASS.test(e.getAttribute("class") || "") || e.children.length) continue;
    const text = (e.textContent || "").replace(/\s+/g, " ").trim();
    if (text && /\d/.test(text) && text.length <= 40 && !found.has(text)) found.set(text, /\d{4}/.test(text) ? "full" : "short");
  }
  return found;
}

/** The script that writes today's date over the frozen texts (any element, so it
 *  also works after Funnelish rewrites the paragraph's markup). */
function script(locale: string, dates: Map<string, Format>) {
  const list = JSON.stringify([...dates].map(([text, f]) => [text, f === "full" ? 1 : 0]));
  return `<script ${SCRIPT_ATTR}>(function(){var L=${JSON.stringify(locale)},D=${list.replace(/</g, "\\u003c")},n=new Date(),`
    + `f=[new Intl.DateTimeFormat(L,{day:"numeric",month:"long"}).format(n),new Intl.DateTimeFormat(L,{day:"numeric",month:"long",year:"numeric"}).format(n)];`
    + `function run(){var w=document.createTreeWalker(document.body,4),t;while((t=w.nextNode())){var v=t.nodeValue,o=v;`
    + `for(var i=0;i<D.length;i++)if(v.indexOf(D[i][0])>-1)v=v.split(D[i][0]).join(f[D[i][1]]);if(v!==o)t.nodeValue=v;}}`
    + `if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();})();</script>`;
}

/** After translation: adds the script when the page shows a frozen "today". */
export function applyDynamicDates(html: string, locale: string, captured?: Date) {
  const clean = withoutDynamicDate(html);
  const dates = frozen(parseHTML(clean).document, locale, captured);
  if (!dates.size) return { html: clean, dates: [] as string[] };
  // Inserted as text: the rest of the approved page stays byte for byte.
  const tag = script(locale, dates);
  // The approved page forbids scripts (CSP script-src 'none'): allow only this one,
  // by its hash, so the local review shows the same date as Funnelish.
  const hash = "'sha256-" + createHash("sha256").update(tag.replace(/^<script[^>]*>|<\/script>$/g, "")).digest("base64") + "'";
  const allowed = clean.replace(/(<meta[^>]*Content-Security-Policy[^>]*>)/i, (meta) => meta.replace(/script-src[^;"]*/i, "script-src " + hash));
  const at = allowed.toLowerCase().lastIndexOf("</body>");
  return { html: at < 0 ? allowed + tag : allowed.slice(0, at) + tag + allowed.slice(at), dates: [...dates.keys()] };
}

/** The page's date script, for the Funnelish custom-code block (section 5). */
export function dynamicDateScript(html: string) {
  return html.match(new RegExp(`<script ${SCRIPT_ATTR}(?:="")?>[\\s\\S]*?<\\/script>`))?.[0];
}

/** The approved page without our date script: the layout must read the frozen
 *  text the script looks for, not the date of the day the page was sent. */
export function withoutDynamicDate(html: string) {
  return html.replace(new RegExp(`<script ${SCRIPT_ATTR}(?:="")?>[\\s\\S]*?<\\/script>`, "g"), "")
    .replace(/(<meta[^>]*Content-Security-Policy[^>]*>)/i, (meta) => meta.replace(/script-src 'sha256-[^']+'/i, "script-src 'none'"));
}

/** For the local review, where scripts are blocked: the frozen dates written as
 *  the date of the request (the served copy only; the approved file is unchanged). */
export function datesAsOf(html: string, now = new Date()) {
  const tag = dynamicDateScript(html);
  const list = tag?.match(/D=(\[\[[\s\S]*?\]\]),n=/)?.[1];
  const locale = tag?.match(/var L=("[^"]+")/)?.[1];
  if (!tag || !list || !locale) return html;
  const L = JSON.parse(locale) as string, D = JSON.parse(list) as [string, number][];
  const [before, after] = [html.slice(0, html.indexOf(tag)), html.slice(html.indexOf(tag))];
  let out = before;
  for (const [text, full] of D) out = out.split(text).join(fmt(L, full ? "full" : "short", now));
  return out + after;
}
