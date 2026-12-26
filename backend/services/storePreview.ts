// Section 4: the Shopify sales page sells on the page itself, but its bundles are only added
// when the page is converted for Funnelish. The local preview shows them in the same place so
// the user reviews what is sent. Only the response changes: the approved file (and its hash),
// which the conversion reads, never contains them.
import { runInNewContext } from "node:vm";
import { parseHTML } from "linkedom";
import { buildStoreBundles, type Library, type StoreOffers } from "./funnelishLibrary.js";

/** Runs the block's own script here: the sandboxed preview runs none. */
function renderBundles(html: string) {
  const { document } = parseHTML(`<html><body>${html}</body></html>`);
  const script = document.querySelector("script")!;
  runInNewContext(script.textContent!, { document: { currentScript: script, readyState: "complete" }, requestAnimationFrame: (run: () => void) => run(), URL, Intl }, { timeout: 2000 });
  document.querySelectorAll("script").forEach((s: Element) => s.remove());
  return document.body.innerHTML.replace(/@import url\([^)]*\);?/g, "");
}

export function withStoreBundles(html: string, opts: { library: NonNullable<Library["bundles"]>; offers: StoreOffers; brandColour: string; image: (src: string) => string }) {
  const { document } = parseHTML(html);
  const views: Element[] = [...document.querySelectorAll("[data-visual-layout]")];
  if (!views.length) views.push(document.body);
  const texts: string[] = [];
  const read = (n: any) => {
    if (n.nodeType === 3) texts.push(n.textContent);
    else if (!/^(script|style|template)$/i.test(n.nodeName)) for (const c of n.childNodes) read(c);
  };
  read(views[0]);
  // The block only accepts web addresses; the local photos replace them after it is rendered.
  const photos: string[] = [];
  let block = renderBundles(buildStoreBundles(opts.library, opts.offers, {
    brandColour: opts.brandColour, pageText: texts.join(" "),
    image: (src) => `https://preview.invalid/bundle-${photos.push(opts.image(src)) - 1}.webp`,
  }));
  block = block.replace(/https:\/\/preview\.invalid\/bundle-(\d+)\.webp/g, (_, i) => photos[Number(i)]);
  views.forEach((view, i) => {
    // One id per layout: the hidden one of the two cannot be scrolled to.
    const id = "bundles-" + (view.getAttribute("data-visual-layout") || i);
    const holder = document.createElement("div");
    holder.id = id;
    holder.setAttribute("style", "max-width:1170px;margin:30px auto;padding:0 10px;box-sizing:border-box");
    holder.innerHTML = block;
    const comments = view.querySelector('[data-library-component="reviews"]');
    const contacts = [...view.querySelectorAll('section, [class*="section_wrapper"]')].filter((s) => /@[\w-]+\.\w+/.test(s.textContent ?? "") || s.querySelector('a[href^="mailto:"]')).find((s, _, all) => !all.some((o) => o !== s && s.contains(o)));
    if (comments) comments.after(holder);
    else if (contacts) contacts.before(holder);
    else view.append(holder);
    for (const a of view.querySelectorAll('a[data-original-href="#next-step"]')) a.setAttribute("href", "#" + id);
  });
  return document.toString();
}
