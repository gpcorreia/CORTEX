import { chromium, type Page, type BrowserContext } from "playwright";
import { mkdir, writeFile, readFile, mkdtemp } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { parseHTML } from "linkedom";
import {
  captureViewport,
  sanitizeCapture,
  placeholder,
  type PageCapture,
} from "./funnelCapture.js";

export const originalViewports = {
  desktop: { width: 1440, height: 1000 },
  mobile: { width: 390, height: 844 },
};
export interface VisualResource {
  url: string;
  file: string;
  mime: string;
  status: number;
  bytes: number;
  sha256: string;
  error?: string;
  frozenFile?: string;
  replayFile?: string;
  originalFile?: string;
  textEncoding?: string;
}
export interface VisualNode {
  id: string;
  parent: string | null;
  tag: string;
  text: string;
  rect: { x: number; y: number; width: number; height: number };
  style: Record<string, string>;
  before: Record<string, string>;
  after: Record<string, string>;
  lines: number;
}
export interface VisualOccurrence {
  node: string;
  kind: string;
  url: string;
  currentSrc?: string;
  srcset?: string;
  media?: string;
  rect: VisualNode["rect"];
  localFile?: string;
  missing?: boolean;
}
export interface VisualSnapshot {
  encoding?: string;
  html: string;
  nodes: VisualNode[];
  occurrences: VisualOccurrence[];
  sheets: { url: string; media: string; rules: string[]; error?: string }[];
  fonts: unknown[];
  height: number;
  width: number;
  overflow: number;
  unsupported?: { tag: string; node: string; reason: string }[];
}
export interface OriginalCaptureReport {
  visualValidated?: boolean;
  version: 1;
  directory: string;
  url: string;
  resources: VisualResource[];
  views: Record<string, any>;
  limitations: string[];
  status: "captured" | "differences" | "incomplete" | "validated";
  createdAt: string;
}
export interface OriginalCaptureOptions {
  viewports?: typeof originalViewports;
  directory?: string;
  compare?: boolean;
  interactions?: boolean;
  maxScrollSteps?: number;
  navigationTimeout?: number;
}
const sha = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const extension = (mime: string, url: string) =>
  mime.includes("css")
    ? ".css"
    : mime.includes("svg")
      ? ".svg"
      : mime.includes("woff2")
        ? ".woff2"
        : mime.includes("woff")
          ? ".woff"
          : mime.includes("font") || /\.(ttf|otf)(?:\?|$)/i.test(url)
            ? ".ttf"
            : mime.includes("png")
              ? ".png"
              : mime.includes("jpeg")
                ? ".jpg"
                : mime.includes("gif")
                  ? ".gif"
                  : mime.includes("avif")
                    ? ".avif"
                    : mime.includes("webp")
                      ? ".webp"
                      : mime.includes("video")
                        ? ".mp4"
                        : ".bin";
const absolute = (value: string, base: string) => {
  try {
    return new URL(value, base).href;
  } catch {
    return "";
  }
};

/** Wait for observable layout and text stability, not a possibly endless network-idle. */
export async function settlePage(page: Page, maxMs = 9000) {
  const started = Date.now();
  const fontReady = await Promise.race([
    page.evaluate(() => document.fonts.ready.then(() => true)),
    delay(maxMs).then(() => false),
  ]);
  await page.evaluate(async () => {
    await Promise.race([
      Promise.all(
        [...document.images]
          .filter((i) => i.complete && i.naturalWidth)
          .map((i) => i.decode().catch(() => {})),
      ),
      new Promise((r) => setTimeout(r, 2000)),
    ]);
  });
  let previous = "",
    stable = 0,
    sample: any;
  while (Date.now() - started < maxMs) {
    sample = await page.evaluate(() => ({
      height: document.documentElement.scrollHeight,
      width: document.documentElement.scrollWidth,
      nodes: document.querySelectorAll("*").length,
      text: document.body.innerText,
      images: [...document.images].filter((i) => {
        const b = i.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && !i.complete;
      }).length,
    }));
    const key = JSON.stringify(sample);
    stable = key === previous ? stable + 1 : 0;
    previous = key;
    if (stable >= 3 && sample.images === 0)
      return { stable: true, fontReady, pendingImages: 0 };
    await delay(250);
  }
  return { stable: false, fontReady, pendingImages: sample?.images ?? 0 };
}

/** Chromium can retain a native SELECT label's pre-font-load baseline even after
 * document.fonts.ready. Recreate only that native paint box in the capture
 * browser, keeping its attributes, options, value and measured size unchanged.
 * Apply the same normalization to public capture and replay; never to saved UI. */
export async function normalizeNativeSelectPaint(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const select of [...document.querySelectorAll('select')]) {
      select.style.height = getComputedStyle(select).height;
      const copy = select.cloneNode(true) as HTMLSelectElement;
      copy.value = select.value;
      copy.selectedIndex = select.selectedIndex;
      select.replaceWith(copy);
    }
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
}
export async function progressiveScroll(page: Page, maxSteps = 180) {
  let bottomStable = 0,
    previous = "",
    steps = 0;
  for (; steps < maxSteps; steps++) {
    const s = await page.evaluate(() => {
      window.scrollBy(0, Math.max(300, innerHeight * 0.7));
      return {
        bottom:
          scrollY + innerHeight >= document.documentElement.scrollHeight - 2,
        height: document.documentElement.scrollHeight,
        nodes: document.querySelectorAll("*").length,
      };
    });
    const signature = s.height + ":" + s.nodes;
    bottomStable = s.bottom && signature === previous ? bottomStable + 1 : 0;
    previous = signature;
    if (bottomStable >= 4) break;
    await delay(s.bottom ? 400 : 130);
  }
  await page.evaluate(() => scrollTo(0, 0));
  // Lazy images the page's own loader did not swap (src still the 1×1 data: GIF,
  // real file in data-src): load them now, bounded. Enery Saver, 2026-12-19: the
  // re-capture kept the placeholders, so the feature GIFs were never downloaded,
  // never branded and the template features got empty images.
  await page.evaluate(async () => {
    const waits: Promise<unknown>[] = [];
    for (const img of [...document.querySelectorAll("img")]) {
      const src = img.getAttribute("src") || "";
      if (src && !src.startsWith("data:")) continue;
      const real = ["data-src", "data-lazy-src", "data-original", "data-original-src"]
        .map((a) => img.getAttribute(a) || "")
        .find((u) => u && !u.startsWith("data:"));
      if (!real) continue;
      img.loading = "eager";
      const srcset = img.getAttribute("data-srcset");
      if (srcset) img.srcset = srcset;
      img.src = real;
      waits.push(Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]));
    }
    await Promise.all(waits);
  });
  return {
    complete: bottomStable >= 4,
    steps,
    height: await page.evaluate(() => document.documentElement.scrollHeight),
  };
}

// Browser-side snapshot: original rules remain responsive; computed values are diagnostics.
// Every element still carries its complete computed style, ::before and ::after
// (all listed properties plus every custom property). Identical style objects
// cross the browser protocol once, in a table, and are re-linked here: theme
// variables repeated on thousands of elements made the old payload ~80 MB per
// view and state, and its transfer dominated capture time. The returned
// snapshot, and the snapshot.json written from it, are unchanged.
export async function inspectVisual(page: Page): Promise<VisualSnapshot> {
  const raw: any = await page.evaluate(
    `((__name)=>(${function () {
      const nodes: any[] = [],
        occurrences: any[] = [];
      const styleTable: Record<string, string>[] = [],
        styleIndex = new Map<string, number>();
      const intern = (o: Record<string, string>) => {
        const key = JSON.stringify(o);
        let i = styleIndex.get(key);
        if (i === undefined) {
          i = styleTable.length;
          styleTable.push(o);
          styleIndex.set(key, i);
        }
        return i;
      };
      let count = 0;
      const props = [
        "display",
        "visibility",
        "position",
        "top",
        "right",
        "bottom",
        "left",
        "z-index",
        "box-sizing",
        "width",
        "height",
        "min-width",
        "max-width",
        "min-height",
        "max-height",
        "margin",
        "padding",
        "gap",
        "row-gap",
        "column-gap",
        "font-family",
        "font-size",
        "font-weight",
        "font-style",
        "line-height",
        "letter-spacing",
        "text-align",
        "color",
        "background",
        "background-image",
        "background-size",
        "background-position",
        "background-repeat",
        "border",
        "border-top",
        "border-right",
        "border-bottom",
        "border-left",
        "border-radius",
        "box-shadow",
        "opacity",
        "overflow",
        "overflow-x",
        "overflow-y",
        "flex",
        "flex-direction",
        "flex-wrap",
        "justify-content",
        "align-items",
        "grid-template-columns",
        "grid-template-rows",
        "object-fit",
        "object-position",
        "aspect-ratio",
        "transform",
        "white-space",
        "content",
      ];
      const isCustom = (k: string) =>
        k.charCodeAt(0) === 45 && k.charCodeAt(1) === 45;
      // Iterating a computed declaration (Array.from) is the slow part of a
      // snapshot. Chrome lists its fixed set of standard properties, then the
      // element's custom properties, so read the custom ones from the tail and
      // accept that only when what precedes them is exactly the standard count
      // (then no custom property can hide earlier); otherwise read every index.
      const base = getComputedStyle(document.documentElement);
      let standardCount = 0;
      for (let i = 0, n = base.length; i < n; i++)
        if (!isCustom(base.item(i))) standardCount++;
      const customNames = (s: CSSStyleDeclaration) => {
        const n = s.length,
          names: string[] = [];
        for (let i = n - 1; i >= 0; i--) {
          const k = s.item(i);
          if (!isCustom(k)) break;
          names.push(k);
        }
        if (n - names.length === standardCount) return names.reverse();
        names.length = 0;
        for (let i = 0; i < n; i++) {
          const k = s.item(i);
          if (isCustom(k)) names.push(k);
        }
        return names;
      };
      const styles = (e: Element, p?: string) => {
        const s = getComputedStyle(e, p),
          o: any = {};
        for (const k of [...props, ...customNames(s)])
          o[k] = s.getPropertyValue(k);
        return o;
      };
      count = Math.max(
        0,
        ...Array.from(document.querySelectorAll("[data-visual-node]")).map(
          (e) => Number(e.getAttribute("data-visual-node")?.slice(1)) || 0,
        ),
      );
      for (const e of Array.from(document.querySelectorAll("*")))
        if (!e.hasAttribute("data-visual-node"))
          e.setAttribute("data-visual-node", "v" + ++count);
      for (const e of Array.from(document.querySelectorAll("*"))) {
        const b = e.getBoundingClientRect(),
          id = e.getAttribute("data-visual-node")!,
          rect = {
            x: b.x + scrollX,
            y: b.y + scrollY,
            width: b.width,
            height: b.height,
          };
        const s = styles(e),
          before = styles(e, "::before"),
          after = styles(e, "::after");
        let lines = 0;
        if (
          e.childNodes.length &&
          Array.from(e.childNodes).some(
            (n) => n.nodeType === 3 && n.textContent?.trim(),
          )
        ) {
          const r = document.createRange();
          r.selectNodeContents(e);
          lines = new Set(
            Array.from(r.getClientRects()).map((x) => Math.round(x.top)),
          ).size;
        }
        nodes.push({
          id,
          parent: e.parentElement?.getAttribute("data-visual-node") ?? null,
          tag: e.tagName,
          text: (e.textContent || "").trim().slice(0, 500),
          rect,
          style: intern(s),
          before: intern(before),
          after: intern(after),
          lines,
        });
        const add = (kind: string, url: string, extra: any = {}) => {
          if (url) occurrences.push({ node: id, kind, url, rect, ...extra });
        };
        if (e instanceof HTMLImageElement) {
          const current =
            e.getAttribute("data-visual-original-animation") ||
            e.currentSrc ||
            e.src;
          add("image", current, { currentSrc: current, srcset: e.srcset });
          for (const a of [
            "data-original",
            "data-original-src",
            "data-src",
            "data-lazy-src",
          ])
            add("lazy", e.getAttribute(a) || "");
          for (const set of [e.srcset, e.getAttribute("data-srcset") || ""])
            for (const m of set.matchAll(
              /(?:^|,\s*)(\S+)\s+\d+(?:\.\d+)?[wx](?=\s*(?:,|$))/g,
            ))
              add("variant", m[1], { srcset: set });
        }
        if (e.tagName === "SOURCE") {
          add(
            "source",
            e.getAttribute("src") || e.getAttribute("srcset") || "",
            {
              srcset: e.getAttribute("srcset"),
              media: e.getAttribute("media"),
            },
          );
          for (const m of (e.getAttribute("srcset") || "").matchAll(
            /(?:^|,\s*)(\S+)\s+\d+(?:\.\d+)?[wx](?=\s*(?:,|$))/g,
          ))
            add("variant", m[1], {
              media: e.getAttribute("media"),
              srcset: e.getAttribute("srcset"),
            });
        }
        if (
          e.tagName === "SOURCE" &&
          e.getAttribute("srcset") &&
          !/\s\d+(?:\.\d+)?[wx]/.test(e.getAttribute("srcset")!)
        )
          add("variant", e.getAttribute("srcset")!, {
            media: e.getAttribute("media"),
            srcset: e.getAttribute("srcset"),
          });
        if (e.tagName.toLowerCase() === "use")
          add(
            "svg-symbol",
            e.getAttribute("href") || e.getAttribute("xlink:href") || "",
          );
        if (e instanceof HTMLVideoElement) {
          add("video", e.currentSrc || e.src);
          add("poster", e.poster);
        }
        if (e.tagName.toLowerCase() === "image")
          add(
            "svg-image",
            e.getAttribute("href") || e.getAttribute("xlink:href") || "",
          );
        if (e.tagName.toLowerCase() === "svg")
          add("inline-svg", "inline:" + id);
        for (const [kind, value] of [
          ["background", s["background-image"]],
          ["before", before["background-image"]],
          ["after", after["background-image"]],
        ])
          for (const m of (value || "").matchAll(/url\(["']?(.*?)["']?\)/g))
            add(kind, m[1]);
      }
      const sheets = Array.from(document.styleSheets).map((s) => {
        try {
          return {
            url: s.href || "",
            media: s.media.mediaText,
            rules: Array.from(s.cssRules).map((r) => r.cssText),
          };
        } catch (e) {
          return {
            url: s.href || "",
            media: s.media.mediaText,
            rules: [],
            error: String(e),
          };
        }
      });
      const clone = document.documentElement.cloneNode(true) as HTMLElement;
      for(const field of Array.from(document.querySelectorAll('input,textarea,select,option'))){
        const target=clone.querySelector(`[data-visual-node="${field.getAttribute('data-visual-node')}"]`);
        if(!target)continue;
        if(field instanceof HTMLInputElement){target.setAttribute('value',field.value);if(field.checked)target.setAttribute('checked','');else target.removeAttribute('checked');}
        if(field instanceof HTMLTextAreaElement)target.textContent=field.value;
        if(field instanceof HTMLOptionElement){if(field.selected)target.setAttribute('selected','');else target.removeAttribute('selected');}
        // Native select intrinsic height can change when a hydrated option tree
        // is parsed without its original runtime. Preserve this control's measured
        // CSS height, not arbitrary dimensions of the responsive document.
        if(field instanceof HTMLSelectElement)(target as HTMLElement).style.height=getComputedStyle(field).height;
      }
      for (const s of Array.from(document.styleSheets))
        if (!s.href && s.ownerNode instanceof HTMLStyleElement)
          try {
            const id = s.ownerNode.getAttribute("data-visual-node"),
              target = clone.querySelector('[data-visual-node="' + id + '"]');
            if (target && !s.ownerNode.textContent?.trim())
              target.textContent = Array.from(s.cssRules)
                .map((r) => r.cssText)
                .join("\n");
          } catch {}
      for (const s of document.adoptedStyleSheets) {
        const style = document.createElement("style");
        style.textContent = Array.from(s.cssRules)
          .map((r) => r.cssText)
          .join("\n");
        clone.querySelector("head")?.append(style);
        sheets.push({
          url: "",
          media: "",
          rules: Array.from(s.cssRules).map((r) => r.cssText),
        });
      }
      const unsupported = Array.from(document.querySelectorAll("*"))
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return (
            r.width > 0 &&
            r.height > 0 &&
            (e.shadowRoot || ["IFRAME", "CANVAS"].includes(e.tagName))
          );
        })
        .map((e) => ({
          tag: e.tagName,
          node: e.getAttribute("data-visual-node")!,
          reason: e.shadowRoot
            ? "Open shadow DOM requires dedicated component replay"
            : e.tagName === "CANVAS"
              ? "Canvas requires a raster snapshot"
              : "Embedded frame not executed in local preview",
        }));
      return {
        encoding: document.characterSet,
        html: "<!doctype html>\n" + clone.outerHTML,
        nodes,
        occurrences,
        sheets,
        fonts: Array.from(document.fonts).map((f) => ({
          family: f.family,
          status: f.status,
          weight: f.weight,
          style: f.style,
        })),
        height: document.documentElement.scrollHeight,
        width: innerWidth,
        overflow: Math.max(
          0,
          document.documentElement.scrollWidth - innerWidth,
        ),
        unsupported,
        styleTable,
      };
    }.toString()})())((fn)=>fn)`,
  );
  const table: Record<string, string>[] = raw.styleTable;
  delete raw.styleTable;
  // Shared read-only references: equal content, so equal JSON, at a fraction of the memory.
  for (const n of raw.nodes) {
    n.style = table[n.style];
    n.before = table[n.before];
    n.after = table[n.after];
  }
  return raw as VisualSnapshot;
}

export function deriveOriginalPreview(
  html: string,
  base: string,
  resources: VisualResource[],
  snapshot: VisualSnapshot,
  prefix = "../resources/",
) {
  const { document } = parseHTML(html),
    byUrl = new Map(resources.filter((r) => !r.error).map((r) => [r.url, r]));
  const missing: string[] = [];
  document.querySelectorAll("meta[charset]").forEach((n) => n.remove());
  const encoding = document.createElement("meta");
  encoding.setAttribute("charset", "utf-8");
  document.head.prepend(encoding);
  const local = (url: string, css = false) => {
    if (url.startsWith("data:") || url.startsWith("#")) return url;
    const resolved = new URL(url, base);
    const fragment = resolved.hash;
    resolved.hash = "";
    const r = byUrl.get(resolved.href);
    if (r)
      return (
        (css ? "" : prefix) +
        path.basename(r.frozenFile || r.replayFile || r.file) +
        fragment
      );
    missing.push(absolute(url, base));
    return placeholder;
  };
  const rewrite = (s: string) =>
    s.replace(
      /url\(\s*(["']?)(.*?)\1\s*\)/gi,
      (_all, _q, url) => `url("${local(url)}")`,
    );
  document
    .querySelectorAll(
      "script,iframe,object,embed,base,meta[http-equiv],link[rel=preload],link[rel=prefetch],link[rel=modulepreload]",
    )
    .forEach((n) => n.remove());
  stripHiddenFormData(document);
  const rects = new Map(snapshot.nodes.map((n) => [n.id, n.rect]));
  for (const e of Array.from(document.querySelectorAll("*"))) {
    for (const a of Array.from(e.attributes))
      if (
        /^on/i.test(a.name) ||
        /^(srcdoc|integrity|nonce|crossorigin|autofocus|action|formaction|ping)$/i.test(
          a.name,
        )
      )
        e.removeAttribute(a.name);
    if (e.tagName === "LINK") {
      if (e.getAttribute("rel") === "stylesheet") {
        const href = e.getAttribute("href") || "";
        e.setAttribute("href", local(href));
      } else e.remove();
    }
    if (e.tagName === "STYLE") e.textContent = rewrite(e.textContent || "");
    if (e.hasAttribute("style"))
      e.setAttribute("style", rewrite(e.getAttribute("style")!));
    if (e.tagName === "A") {
      e.setAttribute("data-original-href", e.getAttribute("href") || "");
      e.setAttribute("href", "#");
      e.removeAttribute("target");
    }
    if (e.tagName === "BUTTON") e.setAttribute("type", "button");
    if (e.tagName === "FORM") e.setAttribute("data-inert-form", "true");
    if (e.tagName === "IMG") {
      const occurrence = snapshot.occurrences.find(
        (o) =>
          o.node === e.getAttribute("data-visual-node") && o.kind === "image",
      );
      // A data: placeholder never wins over the real lazy file.
      const real = (u?: string | null) => (u && !u.startsWith("data:") ? u : "");
      const src =
        real(occurrence?.currentSrc) ||
        real(e.getAttribute("src")) ||
        real(e.getAttribute("data-src")) ||
        real(e.getAttribute("data-lazy-src")) ||
        occurrence?.currentSrc ||
        e.getAttribute("src") ||
        "";
      const value = local(src);
      e.setAttribute("src", value);
      e.removeAttribute("srcset");
      e.removeAttribute("loading");
      if (value === placeholder) {
        const b = rects.get(e.getAttribute("data-visual-node") || "");
        if (b)
          e.setAttribute(
            "style",
            (e.getAttribute("style") || "") +
              `;width:${b.width}px;height:${b.height}px;visibility:hidden`,
          );
        e.setAttribute("alt", "");
      }
    }
    if (e.tagName === "SOURCE") {
      e.removeAttribute("srcset");
      e.removeAttribute("src");
    }
    if (e.tagName === "VIDEO") {
      e.removeAttribute("autoplay");
      e.removeAttribute("src");
      e.setAttribute("preload", "none");
      if (e.hasAttribute("poster"))
        e.setAttribute("poster", local(e.getAttribute("poster")!));
    }
    if (e.tagName.toLowerCase() === "image")
      for (const a of ["href", "xlink:href"])
        if (e.hasAttribute(a)) e.setAttribute(a, local(e.getAttribute(a)!));
    if (e.tagName.toLowerCase() === "use")
      for (const a of ["href", "xlink:href"]) {
        const v = e.getAttribute(a);
        if (v && !v.startsWith("#")) e.setAttribute(a, local(v));
      }
  }
  // CSP is defence in depth: no scripts, forms, frames or external connections.
  const csp = document.createElement("meta");
  csp.setAttribute("http-equiv", "Content-Security-Policy");
  csp.setAttribute(
    "content",
    "default-src 'none'; script-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'",
  );
  document.head.prepend(csp);
  return {
    html: "<!doctype html>\n" + document.documentElement.outerHTML,
    missing: [...new Set(missing)],
  };
}

async function editorialStates(page: Page, dir: string) {
  const states: any[] = [];
  const candidates = page.locator(
    'details > summary, .faq-header, .accordion-header, [class*="accordion-item_header"], button[aria-expanded="false"], [role="button"][aria-expanded="false"], button[aria-label*="next" i], button[aria-label*="volgende" i], .swiper-button-next, .slider-button--next, button[class*="read-more" i], button:has-text("Read more"), button:has-text("Lees meer"), button:has-text("Läs mer")',
  );
  const count = Math.min(await candidates.count(), 16);
  for (let i = 0; i < count; i++) {
    const el = candidates.nth(i),
      description =
        ((await el.textContent()) || "") +
        " " +
        ((await el.getAttribute("aria-label")) || "");
    if (
      /cart|buy|order|checkout|subscribe|newsletter|cookie|consent|bestel|koop|winkel|accept|save|publish/i.test(
        description,
        ) && !(await el.evaluate(e => e.matches('details > summary,.faq-header,.accordion-header,[class*="accordion-item_header"]')))
    )
      continue;
    if (!(await el.isVisible())) continue;
    const safe = await el.evaluate((e) =>
      Boolean(
        e.closest(
          'details,[class*="faq" i],[class*="accordion" i],[class*="carousel" i],[class*="slider" i],[class*="swiper" i],[class*="read-more" i]',
        ),
      ),
    );
    const readMore = /^(?:read more|lees meer|läs mer|show more)\s*$/i.test(
      description.trim(),
    );
    if (!safe && !readMore) continue;
    if (
      await el.evaluate((e) =>
        Boolean(e.closest("form") || e.getAttribute("type") === "submit"),
      )
    )
      continue;
    try {
      await el.click({ timeout: 1500 });
      await settlePage(page, 2000);
      await page.evaluate(() => scrollTo(0, 0));
      const snapshot = await inspectVisual(page),
        name = `state-${states.length + 1}`;
      await mkdir(path.join(dir, name), { recursive: true });
      await writeFile(path.join(dir, name, "rendered.html"), snapshot.html);
      await writeFile(
        path.join(dir, name, "snapshot.json"),
        JSON.stringify(snapshot),
      );
      await page.screenshot({
        path: path.join(dir, name, "original.png"),
        fullPage: true,
        animations: "disabled",
        timeout: 15000,
      });
      states.push({ name, trigger: description });
      if (
        (await el.getAttribute("aria-expanded")) === "true" ||
        (await el.evaluate((e) => Boolean(e.closest("details")?.open)))
      )
        await el.click({ timeout: 1500 });
    } catch (error) {
      states.push({ trigger: description, error: String(error) });
    }
  }
  const total = await candidates.count();
  await writeFile(
    path.join(dir, "interaction-inventory.json"),
    JSON.stringify(
      {
        candidates: total,
        inspectionLimit: 16,
        inspected: count,
        captured: states.length,
        policy:
          "Only editorial toggles/carousels/read-more; no forms or commercial actions",
        truncated: total > count,
      },
      null,
      2,
    ),
  );
  if (total > count)
    states.push({
      error:
        "Editorial interaction safety limit reached; additional states were not inspected",
    });
  return states;
}

/** Read-only public capture, no translation/branding/AI. One immutable directory per run. */
export async function captureOriginalSite(
  url: string,
  options: OriginalCaptureOptions = {},
) {
  const directory =
    options.directory ??
    (await mkdtemp(path.join(os.tmpdir(), "original-capture-")));
  await mkdir(path.join(directory, "resources"), { recursive: true });
  const report: OriginalCaptureReport = {
    version: 1,
    directory,
    url,
    resources: [],
    views: {},
    limitations: [],
    status: "captured",
    createdAt: new Date().toISOString(),
  };
  const resources = new Map<string, VisualResource>(),
    pending = new Set<Promise<void>>(),
    rawCss = new Map<string, string>();
  const saveReport = () =>
    writeFile(
      path.join(directory, "manifest.json"),
      JSON.stringify(report, null, 2),
    );
  const record = async (
    url: string,
    mime: string,
    status: number,
    body: Buffer,
    textEncoding?: string,
  ) => {
    if (resources.has(url)) return;
    if (body.length > 100 * 1024 * 1024) {
      resources.set(url, {
        url,
        mime,
        status,
        bytes: body.length,
        file: "",
        sha256: "",
        error: "Resource exceeds 100 MB",
      });
      return;
    }
    if (!mime || mime.includes("octet-stream")) {
      const signature = body.toString("ascii", 0, 4);
      if (signature === "wOF2") mime = "font/woff2";
      else if (signature === "wOFF") mime = "font/woff";
      else if (body.toString("utf8", 0, 500).includes("<svg"))
        mime = "image/svg+xml";
    }
    const hash = sha(body),
      file = "resources/" + hash + extension(mime, url);
    await writeFile(path.join(directory, file), body, { flag: "wx" }).catch(
      (e) => {
        if (e.code !== "EEXIST") throw e;
      },
    );
    resources.set(url, {
      url,
      mime,
      status,
      bytes: body.length,
      file,
      sha256: hash,
      textEncoding,
    });
    if (mime.includes("css")) rawCss.set(url, body.toString("utf8"));
  };
  const browser = await chromium.launch({ channel: "chrome" });
  const compatibility: any = {},
    snapshots: Record<string, VisualSnapshot> = {};
  try {
    for (const [label, viewport] of Object.entries(options.viewports||originalViewports)) {
      const viewDir = path.join(directory, label);
      await mkdir(viewDir, { recursive: true });
      const context = await browser.newContext({
        viewport,
        deviceScaleFactor: 1,
        locale: "en-US",
        colorScheme: "light",
        serviceWorkers: "block",
      });
      // Only public read requests; source JS may render but cannot submit or purchase.
      const blockedRequests: { url: string; method: string; reason: string }[] =
        [];
      await context.route("**/*", (r) => {
        const request = r.request(),
          tracking =
            /google-analytics|googletagmanager|connect\.facebook\.net/.test(
              request.url(),
            );
        if (tracking || !["GET", "HEAD"].includes(request.method())) {
          blockedRequests.push({
            url: request.url(),
            method: request.method(),
            reason: tracking
              ? "tracking"
              : "read-only capture: non-GET/HEAD request blocked",
          });
          return r.abort();
        }
        return r.continue();
      });
      const page = await context.newPage();
      page.on("response", (response) => {
        const type = response.request().resourceType();
        if (!["image", "font", "stylesheet", "media"].includes(type)) return;
        const task = (async () => {
          try {
            if (!response.ok()) throw Error("HTTP " + response.status());
            await record(
              response.url(),
              response.headers()["content-type"] || "",
              response.status(),
              await response.body(),
              type==='stylesheet'?'utf-8':undefined,
            );
          } catch (e) {
            if (!resources.has(response.url()))
              resources.set(response.url(), {
                url: response.url(),
                mime: "",
                status: response.status(),
                file: "",
                bytes: 0,
                sha256: "",
                error: String(e),
              });
          }
        })();
        pending.add(task);
        void task.finally(() => pending.delete(task));
      });
      page.on("requestfailed", (request) => {
        if (
          ["image", "font", "stylesheet", "media"].includes(
            request.resourceType(),
          ) &&
          !resources.has(request.url())
        )
          resources.set(request.url(), {
            url: request.url(),
            mime: "",
            status: 0,
            file: "",
            bytes: 0,
            sha256: "",
            error: request.failure()?.errorText,
          });
      });
      try {
        const response = await page.goto(url, {
          waitUntil: "domcontentloaded",
          timeout: options.navigationTimeout ?? 45000,
        });
        if (!response?.ok())
          throw Error("Navigation HTTP " + response?.status());
        await writeFile(
          path.join(viewDir, "received.html"),
          await response.body(),
        );
        await settlePage(page);
        const scroll = await progressiveScroll(page, options.maxScrollSteps);
        const settled = await settlePage(page);
        if (!scroll.complete || !settled.stable || !settled.fontReady)
          report.limitations.push(
            `${label}: incomplete scroll/layout/font stabilization`,
          );
        await page.evaluate(() => scrollTo(0, 0));
        // Freeze animated image frames consistently in original and derived preview.
        await page.evaluate(() => {
          for (const v of document.querySelectorAll("video")) v.pause();
          for (const a of document.getAnimations()) {
            try {
              a.pause();
              a.currentTime = 0;
            } catch {}
          }
        });
        // Archive the unmodified DOM before reproducibility-only animation normalization.
        await writeFile(
          path.join(viewDir, "rendered.html"),
          await page.content(),
        );
        await Promise.allSettled([...pending]);
        const frames: Record<string, string> = {};
        for (const resource of resources.values())
          if (!resource.error && /gif|webp/.test(resource.mime)) {
            try {
              const bytes = await readFile(path.join(directory, resource.file)),
                metadata = await sharp(bytes, { animated: true }).metadata();
              if ((metadata.pages ?? 1) > 1) {
                const frame = await sharp(bytes, { page: 0, pages: 1 })
                  .png()
                  .toBuffer();
                resource.frozenFile = "resources/" + sha(frame) + ".png";
                await writeFile(
                  path.join(directory, resource.frozenFile),
                  frame,
                );
                frames[resource.url] =
                  "data:image/png;base64," + frame.toString("base64");
              }
            } catch {}
          }
        await page.evaluate(async (frames) => {
          for(const select of document.querySelectorAll('select'))select.style.height=getComputedStyle(select).height;
          for (const image of document.images) {
            const source = image.currentSrc || image.src;
            if (frames[source]) {
              image.setAttribute("data-visual-original-animation", source);
              image
                .closest("picture")
                ?.querySelectorAll("source")
                .forEach((s) => s.removeAttribute("srcset"));
              image.removeAttribute("srcset");
              // A lazy image outside the viewport never loads, so decode() would wait forever
              // (Enery Saver, mobile, 2026-12-19: the whole download hung). Load it now, bounded.
              image.loading = "eager";
              image.src = frames[source];
              await Promise.race([
                image.decode().catch(() => {}),
                new Promise((r) => setTimeout(r, 3000)),
              ]);
            }
          }
        }, frames);
        await normalizeNativeSelectPaint(page);
        const snapshot = await inspectVisual(page);
        snapshots[label] = snapshot;
        report.limitations.push(
          ...(snapshot.unsupported ?? []).map(
            (u) => `${label}: ${u.node} ${u.reason}`,
          ),
        );
        compatibility[label] = await captureViewport(page);
        await writeFile(
          path.join(viewDir, "comparison-rendered.html"),
          snapshot.html,
        );
        await writeFile(
          path.join(viewDir, "snapshot.json"),
          JSON.stringify(snapshot),
        );
        await writeFile(
          path.join(viewDir, "stylesheets.json"),
          JSON.stringify(snapshot.sheets, null, 2),
        );
        await writeFile(
          path.join(viewDir, "computed.css"),
          snapshot.nodes
            .map(
              (n) =>
                `[data-visual-node="${n.id}"]{${Object.entries(n.style)
                  .map(([k, v]) => `${k}:${v}`)
                  .join(";")}}`,
            )
            .join("\n"),
        );
        await page.screenshot({
          path: path.join(viewDir, "original.png"),
          fullPage: true,
          animations: "disabled",
          timeout: 30000,
        });
        for (const sheet of snapshot.sheets)
          if (sheet.url && !resources.has(sheet.url)) {
            try {
              const r = await context.request.get(sheet.url, {
                timeout: 15000,
              });
              if (!r.ok()) throw Error("HTTP " + r.status());
              await record(
                sheet.url,
                r.headers()["content-type"] || "text/css",
                r.status(),
                await r.body(),
              );
            } catch (e) {
              report.limitations.push(
                `${label}: stylesheet ${sheet.url}: ${e}`,
              );
            }
          }
        // Persist useful resources never fetched due to visibility/lazy loading, using same session.
        const wanted = new Set(
          snapshot.occurrences
            .filter(
              (o) =>
                !["inline-svg", "source"].includes(o.kind) &&
                // "#id" points inside this document; fetching it re-requests the page.
                !o.url.startsWith("#"),
            )
            .map((o) => absolute(o.url, response.url()))
            .filter((u) => /^https?:/.test(u)),
        );
        for (const target of wanted)
          if (!resources.has(target)) {
            try {
              const r = await context.request.get(target, { timeout: 10000 });
              if (!r.ok()) throw Error("HTTP " + r.status());
              await record(
                target,
                r.headers()["content-type"] || "",
                r.status(),
                await r.body(),
              );
            } catch (e) {
              resources.set(target, {
                url: target,
                file: "",
                mime: "",
                bytes: 0,
                status: 0,
                sha256: "",
                error: String(e),
              });
            }
          }
        const states =
          options.interactions === false
            ? []
            : await editorialStates(page, viewDir);
        report.views[label] = {
          viewport,
          scroll,
          settled,
          states,
          blockedRequests,
          url: response.url(),
          height: snapshot.height,
          overflow: snapshot.overflow,
        };
      } catch (e) {
        report.limitations.push(`${label}: ${e}`);
        report.views[label] = { viewport, error: String(e) };
      } finally {
        await Promise.allSettled([...pending]);
        await context.close();
        report.resources = [...resources.values()];
        await saveReport();
      }
    }
    // Archive CSS verbatim, but write a distinct local replay derivative with rewritten imports/URLs.
    const requestContext = await browser.newContext();
    for (let pass = 0; pass < 6; pass++) {
      const wanted = new Set<string>();
      const cssSources = [
        ...rawCss.entries(),
        ...Object.entries(snapshots).flatMap(([label, s]) =>
          s.sheets
            .filter((x) => !x.url)
            .map(
              (x) =>
                [report.views[label].url, x.rules.join("\n")] as [
                  string,
                  string,
                ],
            ),
        ),
      ];
      for (const [source, css] of cssSources) {
        for (const m of css.matchAll(
          /(?:url\(\s*["']?([^"')]+)["']?\s*\)|@import\s+["']([^"']+)["'])/gi,
        )) {
          const u = absolute(m[1] || m[2], source);
          if (/^https?:/.test(u) && !resources.has(u)) wanted.add(u);
        }
      }
      if (!wanted.size) break;
      const list = [...wanted];
      for (let i = 0; i < list.length; i += 6)
        await Promise.all(
          list.slice(i, i + 6).map(async (u) => {
            try {
              const r = await requestContext.request.get(u, { timeout: 10000 });
              if (!r.ok()) throw Error("HTTP " + r.status());
              await record(
                u,
                r.headers()["content-type"] || "",
                r.status(),
                await r.body(),
              );
            } catch (e) {
              resources.set(u, {
                url: u,
                file: "",
                mime: "",
                bytes: 0,
                status: 0,
                sha256: "",
                error: String(e),
              });
            }
          }),
        );
    }
    await requestContext.close();
    await mkdir(path.join(directory, "original-css"), { recursive: true });
    for (const source of rawCss.keys()) {
      const r = resources.get(source)!;
      r.originalFile = "original-css/" + path.basename(r.file);
      r.replayFile = "resources/" + sha("local-css:" + r.sha256) + ".css";
    }
    for (const [source, css] of rawCss) {
      const resource = resources.get(source)!;
      await writeFile(
        path.join(directory, "original-css", path.basename(resource.file)),
        css,
      );
      const parsedRules = Object.values(snapshots)
        .flatMap((s) => s.sheets)
        .find((s) => s.url === source && s.rules.length)?.rules;
      const charset=resource.textEncoding||resource.mime.match(/charset\s*=\s*["']?([^;"'\s]+)/i)?.[1]||css.match(/^\s*@charset\s+["']([^"']+)["']/i)?.[1]||Object.values(snapshots).find(s=>s.sheets.some(sheet=>sheet.url===source))?.encoding||'utf-8';
      let decoded=css;try{decoded=new TextDecoder(charset).decode(await readFile(path.join(directory,resource.file)));}catch{}
      const localized = decoded
        .replace(/url\(\s*(["']?)(.*?)\1\s*\)/gi, (_m, _q, u) => {
          if (u.startsWith("data:") || u.startsWith("#")) return `url("${u}")`;
          const r = resources.get(absolute(u, source));
          return `url("${r && !r.error ? path.basename(r.replayFile || r.file) : placeholder}")`;
        })
        .replace(/(@import\s+)["']([^"']+)["']/gi, (_m, p, u) => {
          const r = resources.get(absolute(u, source));
          return r && !r.error
            ? `${p}"${path.basename(r.replayFile || r.file)}"`
            : "/* inaccessible import */";
        });
      await writeFile(
        path.join(directory, resource.replayFile!),
        '@charset "UTF-8";\n' + localized.replace(/@charset\s+[^;]+;/gi, ""),
      );
    }
    report.resources = [...resources.values()];
    for (const [label, snapshot] of Object.entries(snapshots)) {
      const ids = new Set(
        Array.from(
          snapshot.html.matchAll(/\sid\s*=\s*(["'])(.*?)\1/g),
          (m) => m[2],
        ),
      );
      for (const o of snapshot.occurrences) {
        // Same-document reference: present when the page defines that id.
        if (o.url.startsWith("#")) {
          if (!ids.has(o.url.slice(1))) o.missing = true;
          continue;
        }
        const r = resources.get(absolute(o.url, report.views[label].url));
        if (r && !r.error) o.localFile = r.file;
        else if (!o.url.startsWith("inline:") && !o.url.startsWith("data:"))
          o.missing = true;
      }
      await writeFile(
        path.join(directory, label, "snapshot.json"),
        JSON.stringify(snapshot),
      );
      const derived = deriveOriginalPreview(
        snapshot.html,
        report.views[label].url,
        report.resources,
        snapshot,
      );
      await writeFile(
        path.join(directory, label, "preview.html"),
        derived.html,
      );
      report.views[label].missing = derived.missing;
      if (options.compare !== false)
        report.views[label].comparison = await compareOriginalPreview(
          browser,
          directory,
          label,
          snapshot,
          report.views[label].viewport,
        );
      for (const state of report.views[label].states ?? []) {
        if (!state.name || state.error) continue;
        const stateDir = path.join(directory, label, state.name);
        const stateSnapshot = JSON.parse(
          await readFile(path.join(stateDir, "snapshot.json"), "utf8"),
        ) as VisualSnapshot;
        const stateDerived = deriveOriginalPreview(
          stateSnapshot.html,
          report.views[label].url,
          report.resources,
          stateSnapshot,
          "../../resources/",
        );
        await writeFile(path.join(stateDir, "preview.html"), stateDerived.html);
        if (options.compare !== false)
          state.comparison = await compareOriginalPreview(
            browser,
            directory,
            label + "/" + state.name,
            stateSnapshot,
            report.views[label].viewport,
          );
      }
    }
    report.visualValidated =
      Object.keys(report.views).length === 2 &&
      Object.values(report.views).every(
        (v) =>
          v.scroll?.complete &&
          v.settled?.stable &&
          v.settled?.fontReady &&
          v.comparison?.passed &&
          (v.states ?? []).every((s: any) => !s.error && s.comparison?.passed),
      );
    report.status =
      report.limitations.length || report.resources.some((r) => r.error)
        ? "incomplete"
        : Object.values(report.views).some(
              (v) =>
                !v.comparison?.passed ||
                (v.states ?? []).some(
                  (s: any) => s.error || !s.comparison?.passed,
                ),
            )
          ? "differences"
          : "validated";
    await saveReport();
    const capture = compatibility.desktop
      ? sanitizeCapture(compatibility.desktop, compatibility.mobile)
      : undefined;
    if (capture) {
      capture.visualArchive = directory;
      if (compatibility.mobile) {
        const mobile = sanitizeCapture(compatibility.mobile);
        capture.responsive = { mobileHtml: mobile.html, mobileCss: mobile.css };
      }
    }
    return { report, snapshots, capture };
  } finally {
    await browser.close();
  }
}

async function compareOriginalPreview(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  directory: string,
  label: string,
  original: VisualSnapshot,
  viewport=originalViewports[label.split('/')[0] as keyof typeof originalViewports],
) {
  // Serve ONLY the derived files/resources. Raw received/rendered HTML is never executable.
  const server = createServer(async (req, res) => {
    const relative = decodeURIComponent(
      (req.url || "/").slice(1).split("?")[0],
    );
    if (
      !/^(?:resources\/[a-f0-9]+\.[a-z0-9]+|(?:desktop|mobile)\/(?:state-\d+\/)?preview\.html)$/.test(
        relative,
      )
    ) {
      res.writeHead(404).end();
      return;
    }
    try {
      const data = await readFile(path.join(directory, relative));
      const ext = path.extname(relative);
      res.setHeader(
        "Content-Type",
        ext === ".html"
          ? "text/html"
          : ext === ".css"
            ? "text/css"
            : ext === ".svg"
              ? "image/svg+xml"
              : ext === ".woff2"
                ? "font/woff2"
                : ext === ".woff"
                  ? "font/woff"
                  : ext === ".ttf"
                    ? "font/ttf"
                    : "image/" + ext.slice(1),
      );
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: "en-US",
    colorScheme: "light",
  });
  try {
    const page = await context.newPage();
    const port = (server.address() as any).port;
    await page.goto(`http://127.0.0.1:${port}/${label}/preview.html`, {
      waitUntil: "load",
    });
    await settlePage(page);
    await normalizeNativeSelectPaint(page);
    const local = await inspectVisual(page);
    const localPath = path.join(directory, label, "local.png");
    await page.screenshot({
      path: localPath,
      fullPage: true,
      animations: "disabled",
    });
    const comparison = await compareImages(
      path.join(directory, label, "original.png"),
      localPath,
      path.join(directory, label),
    );
    const byId = new Map(local.nodes.map((n) => [n.id, n]));
    const geometry: any[] = [];
    for (const node of original.nodes) {
      if (node.rect.width < 1 || node.rect.height < 1) continue;
      const n = byId.get(node.id);
      if (!n) {
        geometry.push({
          node: node.id,
          cause: "missing element",
          tag: node.tag,
        });
        continue;
      }
      const delta = Math.max(
        ...(["x", "y", "width", "height"] as const).map((k) =>
          Math.abs(node.rect[k] - n.rect[k]),
        ),
      );
      const styleChanges = Object.keys(node.style).filter(
        (k) => node.style[k] !== n.style[k],
      );
      if (
        delta > 1 ||
        node.lines !== n.lines ||
        styleChanges.some((k) => /font|color|gap|margin|padding/.test(k))
      )
        geometry.push({
          node: node.id,
          tag: node.tag,
          delta,
          original: node.rect,
          local: n.rect,
          lines: [node.lines, n.lines],
          styleChanges,
          cause: styleChanges.length
            ? "style/font/resource difference"
            : "layout or DOM difference",
        });
    }
    const result = {
      ...comparison,
      height: [original.height, local.height],
      overflow: [original.overflow, local.overflow],
      geometry,
      excludedRegions: [],
      animationPolicy:
        "CSS/Web Animations disabled; animated raster images normalized to their first decoded frame in both views; original DOM and animation bytes archived unchanged",
      nativeControlPolicy: "Native SELECT paint boxes recreated after fonts load in both capture browsers; values, options and measured size preserved; saved preview contains no repaint script",
      passed:
        comparison.ratio < 0.0001 &&
        Math.abs(original.height - local.height) <= 2 &&
        local.overflow === 0 &&
        geometry.length === 0,
    };
    await writeFile(
      path.join(directory, label, "comparison.json"),
      JSON.stringify(result, null, 2),
    );
    // Full-width strips preserve section context even where source lacks semantic section tags.
    await mkdir(path.join(directory, label, "sections"), { recursive: true });
    for (const [name, file] of [
      ["original", path.join(directory, label, "original.png")],
      ["local", localPath],
    ]) {
      const m = await sharp(file).metadata();
      for (let y = 0; y < m.height!; y += 1000)
        await sharp(file)
          .extract({
            left: 0,
            top: y,
            width: m.width!,
            height: Math.min(1000, m.height! - y),
          })
          .png()
          .toFile(path.join(directory, label, "sections", `${name}-${y}.png`));
    }
    const sectionNodes = original.nodes.filter(
      (n) =>
        ["SECTION", "ARTICLE", "HEADER", "FOOTER"].includes(n.tag) &&
        n.rect.width > 100 &&
        n.rect.height > 20,
    );
    for (const node of sectionNodes.slice(0, 100))
      for (const [name, file] of [
        ["original", path.join(directory, label, "original.png")],
        ["local", localPath],
      ]) {
        const m = await sharp(file).metadata(),
          top = Math.max(0, Math.floor(node.rect.y)),
          height = Math.min(Math.ceil(node.rect.height), m.height! - top);
        if (height > 0)
          await sharp(file)
            .extract({ left: 0, top, width: m.width!, height })
            .png()
            .toFile(
              path.join(directory, label, "sections", `${node.id}-${name}.png`),
            );
      }
    await writeFile(
      path.join(directory, label, "sections/index.json"),
      JSON.stringify(
        sectionNodes.map((n) => ({ id: n.id, tag: n.tag, rect: n.rect })),
        null,
        2,
      ),
    );
    return result;
  } finally {
    await context.close();
    await new Promise<void>((r) => server.close(() => r()));
  }
}

export async function compareImages(a: string, b: string, directory: string) {
  const ma = await sharp(a).metadata(),
    mb = await sharp(b).metadata();
  const width = Math.max(ma.width!, mb.width!),
    height = Math.max(ma.height!, mb.height!);
  const raw = async (file: string) =>
    sharp(file)
      .flatten({ background: "white" })
      .extend({
        right: width - (await sharp(file).metadata()).width!,
        bottom: height - (await sharp(file).metadata()).height!,
        background: "white",
      })
      .removeAlpha()
      .raw()
      .toBuffer();
  const [aa, bb] = await Promise.all([raw(a), raw(b)]),
    diff = Buffer.alloc(width * height * 3);
  let changed = 0;
  for (let p = 0; p < aa.length; p += 3) {
    const delta = Math.max(
      Math.abs(aa[p] - bb[p]),
      Math.abs(aa[p + 1] - bb[p + 1]),
      Math.abs(aa[p + 2] - bb[p + 2]),
    );
    if (delta > 16) {
      changed++;
      diff[p] = 255;
    } else {
      const gray = Math.round((aa[p] + aa[p + 1] + aa[p + 2]) / 6 + 110);
      diff[p] = diff[p + 1] = diff[p + 2] = Math.min(255, gray);
    }
  }
  await sharp(diff, { raw: { width, height, channels: 3 } })
    .png()
    .toFile(path.join(directory, "diff.png"));
  await sharp({
    create: { width: width * 2, height, channels: 3, background: "white" },
  })
    .composite([
      {
        input: await sharp(a).flatten({ background: "white" }).toBuffer(),
        left: 0,
        top: 0,
      },
      {
        input: await sharp(b).flatten({ background: "white" }).toBuffer(),
        left: width,
        top: 0,
      },
    ])
    .png()
    .toFile(path.join(directory, "side-by-side.png"));
  return {
    changedPixels: changed,
    totalPixels: width * height,
    ratio: changed / (width * height),
    thresholdPerChannel: 16,
  };
}

/** Hidden form inputs carry the competitor's tracking (pixel ids, session ids)
 *  and the capturing machine's IP and user agent. They never render, so the
 *  faithful copy loses nothing by dropping them. */
export function stripHiddenFormData(document: Document) {
  for (const e of Array.from(
    document.querySelectorAll('input[type=hidden],[hidden] input,[style*="display: none"] > input,[style*="display:none"] > input'),
  ))
    e.remove();
  for (const e of Array.from(document.querySelectorAll("[hidden]")))
    if (!e.textContent?.trim() && !e.querySelector("img,svg,video,picture")) e.remove();
}
