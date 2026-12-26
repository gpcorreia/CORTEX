import { readFile, writeFile, mkdir, readdir, access } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { parseHTML } from "linkedom";
import { MappedView, isDropped, type PageMap, type PageMapFile } from "./pageMap.js";
import { assetKey } from "./funnelPreview.js";
import {fontAliases,rewriteFontDeclarations,applyInlineFontAliases,extractFontFaces} from './fontIsolation.js';
import {editorialTypographyPolicy,editorialTypographyCss,localPoppinsFontCss} from './editorialTypography.js';
import type { CapturedPage, PageCapture, TextBlock } from "./funnelCapture.js";
import type {
  TemplateSet,
  FinalPage,
  CompositionProduct,
  ComposedPage,
} from "./templateComposition.js";
import type { VisualSnapshot } from "./originalCapture.js";
import { stripHiddenFormData } from "./originalCapture.js";
import { ensureMarketFlags, ensureReviewStars, ensureThemeCheck } from "./marketFlags.js";
import { adaptLibraryComponents, adaptMappedReviews, adaptMappedCommerce, withoutConsumed, type LibraryMemory } from "./libraryAdaptation.js";
import { themeComparison } from "./funnelishLibrary.js";
import {
  applyVisualAdaptation,
  type VisualAdaptationPlan,
} from "./visualAdaptationPlan.js";
const sha = (s: string) =>
  createHash("sha256").update(s).digest("hex").slice(0, 16);
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export interface VisualTemplate {
  archive: string;
  components?: Record<string, any>;
}
export interface VisualBundle {
  html: string;
  snapshot: VisualSnapshot;
  assets: Record<string, string>;
  states?: { trigger: string; screenshot?: string; snapshot?: string; error?: string }[];
}
export interface VisualCompositionOptions {
  stage?: "template" | "source" | "branding" | "final";
  adaptation?: VisualAdaptationPlan | null;
}

/** Localize every resource (CSS imports, fonts, SVGs and backgrounds included). */
export async function materializeVisualArchive(
  archive: string,
  view: string,
  project: string,
  id: string,
): Promise<VisualBundle> {
  const directory = path.join(
    project,
    "funil/capture-assets",
    sha(path.resolve(archive) + "/" + id),
  );
  await mkdir(directory, { recursive: true });
  const files = (await readdir(path.join(archive, "resources"))).filter((f) =>
    /^[a-f0-9]+\.[a-z0-9]+$/.test(f),
  );
  const assets: Record<string, string> = {},
    urls = new Map<string, string>();
  for (const name of files) {
    const relative = path
        .relative(project, path.join(directory, name))
        .replaceAll("\\", "/"),
      key = assetKey(relative);
    assets[key] = relative;
    urls.set(name, `/api/workflows/${id}/translation/assets/${key}`);
  }
  const replace = (s: string) =>
    s.replace(
      /(?:\.\.\/)*(?:resources\/)?([a-f0-9]{64}\.[a-z0-9]+)/g,
      (all, name) => urls.get(name) || all,
    );
  // Template images already live in Funnelish: section 5 reuses their own links
  // instead of uploading copies (user, 2026-12-20: navbar, banks, Bancontact,
  // rating are template images; only the logo changes). Library archives only:
  // a competitor's images are never linked.
  if (path.resolve(archive).split(path.sep).includes("funnelish-library")) {
    const manifest = JSON.parse(await readFile(path.join(archive, "manifest.json"), "utf8").catch(() => "{}"));
    const origins: Record<string, string> = {};
    for (const r of manifest.resources || [])
      if (/^https:\/\/(img|images)\.funnelish\.com\//.test(r.url || ""))
        for (const f of [r.file, r.replayFile]) if (f) origins[path.basename(f)] = r.url;
    await writeFile(path.join(directory, "origins.json"), JSON.stringify(origins));
  }
  for (const name of files) {
    const target = path.join(directory, name);
    try {
      await access(target);
    } catch {
      const bytes = await readFile(path.join(archive, "resources", name));
      await writeFile(
        target,
        name.endsWith(".css") ? replace(bytes.toString("utf8")) : bytes,
      );
    }
  }
  const expandImports = async (
    css: string,
    seen = new Set<string>(),
  ): Promise<string> => {
    const pattern =
      /@import\s+(?:url\(\s*(["']?)(.*?)\1\s*\)|["']([^"']+)["'])\s*([^;]*);/gi;
    const matches = [...css.matchAll(pattern)];
    for (const match of matches) {
      const url = match[2] || match[3],
        key = url.split("/").pop()?.split(/[?#]/)[0] || "",
        relative = assets[key];
      if (!relative || !relative.endsWith(".css"))
        throw Error("CSS import não arquivado: " + url);
      let imported = seen.has(key)
        ? ""
        : await expandImports(
            await readFile(path.join(project, relative), "utf8"),
            new Set([...seen, key]),
          );
      let condition = match[4].trim();
      const layer = condition.match(/^layer(?:\(([^)]+)\))?\s*/);
      if (layer) condition = condition.slice(layer[0].length);
      const supports = condition.match(
        /^supports\((.*)\)\s*(?=(?:screen|print|all|not|only|\(|$))/,
      );
      if (supports) condition = condition.slice(supports[0].length);
      if (condition) imported = `@media ${condition}{${imported}}`;
      if (supports) imported = `@supports (${supports[1]}){${imported}}`;
      if (layer) imported = `@layer ${layer[1] || ""}{${imported}}`;
      css = css.replace(match[0], () => imported);
    }
    return css;
  };
  let html = replace(
    await readFile(path.join(archive, view, "preview.html"), "utf8"),
  );
  const d = parseHTML(html).document;
  stripHiddenFormData(d); // archives captured before this rule still hold tracking inputs
  // Inline original styles in their original order so body components can be scoped.
  for (const link of [...d.querySelectorAll("link[rel=stylesheet]")]) {
    const key = (link.getAttribute("href") || "").split("/").pop()!,
      relative = assets[key];
    if (!relative) continue;
    const style = d.createElement("style");
    style.textContent = await expandImports(
      await readFile(path.join(project, relative), "utf8"),
      new Set([key]),
    );
    style.setAttribute("data-original-sheet", key);
    link.replaceWith(style);
  }
  for (const style of [...d.querySelectorAll("style")])
    if (style.textContent?.includes("@import"))
      style.textContent = await expandImports(style.textContent);
  // Captures use local v1… IDs. Namespace them before combining multiple archives;
  // otherwise geometry diagnostics and computed fallback rules address the wrong node.
  const snapshot: VisualSnapshot = JSON.parse(
    await readFile(path.join(archive, view, "snapshot.json"), "utf8"),
  );
  const prefix = "a" + sha(path.resolve(archive) + "/" + view) + "-";
  for (const element of [...d.querySelectorAll("[data-visual-node]")])
    element.setAttribute(
      "data-visual-node",
      prefix + element.getAttribute("data-visual-node"),
    );
  for (const style of [...d.querySelectorAll("style")])
    style.textContent = (style.textContent || "").replace(
      /(data-visual-node=["'])v(\d+)/g,
      "$1" + prefix + "v$2",
    );
  for (const node of snapshot.nodes) {
    node.id = prefix + node.id;
    if (node.parent) node.parent = prefix + node.parent;
  }
  for (const occurrence of snapshot.occurrences)
    occurrence.node = prefix + occurrence.node;
  html = "<!doctype html>\n" + d.documentElement.outerHTML;
  let states: VisualBundle["states"] = [];
  try {
    const manifest = JSON.parse(await readFile(path.join(archive, "manifest.json"), "utf8"));
    states = (manifest.views?.[view]?.states || []).map((s: any) => ({
      trigger: s.trigger || "", error: s.error,
      ...(s.name ? {screenshot:path.join(archive,view,s.name,"original.png"),snapshot:path.join(archive,view,s.name,"snapshot.json")} : {}),
    }));
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  return { html, snapshot, assets, states };
}

function canonical(s: string) {
  const d = parseHTML(
    "<html><body><div>" + s + "</div></body></html>",
  ).document;
  const root = d.querySelector("div")!;
  for (const e of [...root.querySelectorAll("*")])
    for (const a of [...e.attributes]) e.removeAttribute(a.name);
  return root.innerHTML.replace(/\s+/g, " ").trim();
}
function plain(s: string) {
  return s
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;|&#x0*a0;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function inlineField(html: string) {
  const d = parseHTML('<html><body>' + html + '</body></html>').document;
  for (const element of [...d.body.querySelectorAll('*')]) {
    if (!/^(SPAN|STRONG|B|EM|I|U|BR|S|SUP|SUB)$/.test(element.tagName))
      throw Error('A formatação aprovada da hero deve conter apenas texto inline.');
    for (const attribute of [...element.attributes])
      if (attribute.name !== 'style') element.removeAttribute(attribute.name);
    const style = (element as HTMLElement).style;
    const allowed = new Set(['font-family','font-size','font-weight','font-style','color','background-color','text-decoration','letter-spacing','line-height']);
    for (const key of [...style]) {
      const value = style.getPropertyValue(key);
      if (!allowed.has(key) || /url\(|expression\(|[{}]/i.test(value)) style.removeProperty(key);
    }
  }
  return d.body.innerHTML;
}
function visibleText(e: Element) {
  const clone = e.cloneNode(true) as Element;
  clone.querySelectorAll("style,script").forEach((n) => n.remove());
  return plain(clone.textContent || "");
}
const normalize = (u: string) => {
  try {
    return decodeURIComponent(u)
      .replace(/^https?:/, "")
      .split("?")[0];
  } catch {
    return u;
  }
};
export function annotateEditorial(root: Element, source: PageCapture, view: string) {
  const blocks: TextBlock[] = [];
  const bySource = new Map<string, TextBlock>();
  for (const b of source.blocks)
    if (b.kind === "html" && !bySource.has(canonical(b.source)))
      bySource.set(canonical(b.source), b);
  const add = (
    e: Element,
    value: string,
    kind: "html" | "attribute" = "html",
    attribute?: string,
    textNode?: number,
  ) => {
    if (!plain(value)) return;
    const cached =
      kind === "html"
        ? bySource.get(canonical(value))
        : source.blocks.find(
            (b) =>
              b.kind === kind &&
              b.attribute === attribute &&
              b.source === value,
          );
    const b: TextBlock = {
      ...(cached || {
        id: "vb" + sha(kind + (attribute || "") + value),
        source: value,
        kind,
        section:
          e.closest("section,article")?.getAttribute("data-visual-node") ||
          "body",
      }),
      ...(attribute ? { attribute } : {}),
      ...(textNode !== undefined ? { textNode } : {}),
    };
    if (textNode !== undefined) {
      e.setAttribute(
        "data-funnel-text",
        ((e.getAttribute("data-funnel-text") || "") + " " + b.id).trim(),
      );
      e.setAttribute("data-funnel-text-" + b.id, String(textNode));
    } else
      e.setAttribute(
        kind === "html" ? "data-funnel-block" : "data-funnel-" + attribute,
        b.id,
      );
    if (!blocks.some((x) => x.id === b.id)) blocks.push(b);
  };
  const nodes = [
    ...root.querySelectorAll(
      "h1,h2,h3,h4,h5,h6,p,li,blockquote,button,summary,label,figcaption,dt,dd",
    ),
  ];
  for (const e of nodes) {
    if (
      e.querySelector(
        "h1,h2,h3,h4,h5,h6,p,li,blockquote,button,summary,label,figcaption,dt,dd",
      ) ||
      e.querySelector("div,img,svg,input,details")
    )
      continue;
    add(e, canonical(e.innerHTML));
  }
  // Legacy captures also contain standalone span text; retain those without flattening parents.
  for (const e of [...root.querySelectorAll("span")])
    if (!e.closest("[data-funnel-block]")) {
      const b = bySource.get(canonical(e.innerHTML));
      if (b) {
        e.setAttribute("data-funnel-block", b.id);
        if (!blocks.some((x) => x.id === b.id)) blocks.push({ ...b });
      }
    }
  // Direct text in DIVs (FAQ questions, badge labels, captions) must not disappear
  // merely because the legacy block extractor did not recognize their markup.
  // Target the existing text node; adding spans can change flex/grid layout.
  for (const e of [...root.querySelectorAll("*")])
    if (!e.closest("[data-funnel-block],style,script,svg,option,textarea"))
      [...e.childNodes].forEach((n, i) => {
        if (n.nodeType === 3 && n.textContent?.trim())
          add(e, esc(n.textContent), "html", undefined, i);
      });
  for (const e of [
    ...root.querySelectorAll("[placeholder],[alt],[aria-label],[title]"),
  ])
    for (const a of ["placeholder", "alt", "aria-label", "title"]) {
      const value = e.getAttribute(a);
      if (value?.trim()) add(e, value, "attribute", a);
    }
  // A second annotation pass must retain spans/direct nodes already marked by
  // the semantic reader; otherwise CTA labels stay in the source language.
  for(const e of root.querySelectorAll('[data-funnel-block],[data-funnel-text]'))
    for(const id of [e.getAttribute('data-funnel-block'),...(e.getAttribute('data-funnel-text')||'').split(/\s+/)]){
      const b=source.blocks.find(b=>b.id===id);
      if(b&&!blocks.some(x=>x.id===id))blocks.push(b);
    }
  return blocks;
}
function scopeRules(css: string, selector: string, stop?: string) {
  // @scope preserves native specificity, media queries and nested grid/flex rules.
  // Mirror html/body as real wrapper elements so root selectors keep their meaning.
  const rootAdjusted = css
    .replace(/(^|[\s,>+~(])html(?=[\s,.#:[>+~{])/gm, "$1[data-original-html]")
    .replace(/(^|[\s,>+~(])body(?=[\s,.#:[>+~{])/gm, "$1[data-original-body]")
    .replace(/:root\b/g, "[data-original-html]")
    .replace(/@charset\s+[^;]+;/gi, "");
  return `@scope (${selector})${stop ? " to (" + stop + ")" : ""} {\n${rootAdjusted}\n}`;
}
function extractLibraryStyles(
  root: Element,
  styles: Map<string, string[]>,
  prefix: string,
) {
  for (const component of [
    ...root.querySelectorAll("[data-library-component]"),
  ]) {
    let instance = component.getAttribute("data-library-instance");
    if (!instance) {
      instance = prefix + "-" + (styles.size + 1);
      component.setAttribute("data-library-instance", instance);
    }
    const own = [...component.querySelectorAll("style")].filter(
      (e) => e.closest("[data-library-component]") === component,
    );
    const css = own.map((e) => e.textContent || "");
    own.forEach((e) => e.remove());
    styles.set(instance, [...(styles.get(instance) || []), ...css]);
  }
}
function sourceWrapper(
  d: Document,
  body: Element,
  sourceDoc: Document,
  scope: string,
  aliases: Record<string,string> = {},
) {
  const root = d.createElement("div");
  root.setAttribute("data-composition-scope", scope);
  root.setAttribute('data-font-aliases',JSON.stringify(aliases));
  const h = d.createElement("div");
  h.setAttribute("data-original-html", "");
  for (const a of [...sourceDoc.documentElement.attributes])
    if (a.name !== "data-visual-node") h.setAttribute(a.name, a.value);
  const b = d.createElement("div");
  b.setAttribute("data-original-body", "");
  for (const a of [...sourceDoc.body.attributes])
    if (!a.name.startsWith("data-visual")) b.setAttribute(a.name, a.value);
  b.innerHTML = body.innerHTML;
  h.append(b);
  root.append(h);
  return root;
}
function sectionOf(e: Element) {
  let n = e;
  while (n.parentElement && !n.parentElement.matches("main,.main-wrapper,body"))
    n = n.parentElement;
  return n;
}
/** Captured script-generated full-bleed widths must follow the current viewport. */
export function responsiveCapturedWidths(root: Element, snapshot: VisualSnapshot) {
  if (!snapshot.width) return;
  const metrics = new Map(snapshot.nodes.map(n => [n.id, n]));
  for (const e of root.querySelectorAll<HTMLElement>('[data-visual-node][style]')) {
    const rect = metrics.get(e.getAttribute('data-visual-node') || '')?.rect;
    const width = e.style.width;
    if (!rect || Math.abs(rect.x) > 2 || Math.abs(rect.width - snapshot.width) > 2 ||
        !/^\d+(?:\.\d+)?px$/.test(width) || Math.abs(parseFloat(width) - snapshot.width) > 2) continue;
    e.style.width = '100vw';
    e.style.maxWidth = '100vw';
    e.style.marginLeft = 'calc(50% - 50vw)';
    e.style.marginRight = 'calc(50% - 50vw)';
  }
}
export function pruneMappedSource(root: Element, map: PageMap, snapshot: VisualSnapshot) {
  const metrics=new Map(snapshot.nodes.map(n=>[n.id,n]));
  const grids=[...root.querySelectorAll('*')].filter(e=>metrics.get(e.getAttribute('data-visual-node')||'')?.style.display==='grid')
    .map(element=>({element,children:[...element.children].filter(e=>!e.matches('style,script,link')).length}));
  const mapped=new MappedView(map,root,snapshot);
  const dropped=new Set(map.sections.filter(s=>isDropped(s.role)).flatMap(s=>s.items));
  mapped.cut(n=>dropped.has(n));
  for(const {element,children} of grids)if(children>1&&root.contains(element)&&[...element.children].filter(e=>!e.matches('style,script,link')).length===1){
    (element as HTMLElement).style.gridTemplateColumns='minmax(0, 1fr)';
    (element as HTMLElement).style.columnGap='0px';
  }
}

function sourceBody(bundle: VisualBundle, page: "advertorial" | "content", map?: PageMap, source?: PageCapture, view = "desktop") {
  const d = parseHTML(bundle.html).document;
  responsiveCapturedWidths(d.body, bundle.snapshot);
  if (map && source) {
    annotateEditorial(d.body, source, view);
    pruneMappedSource(d.body,map,bundle.snapshot);
    return { doc: d, main: d.body as Element, actions: [], sidebar: undefined };
  }
  const actions: {
    action: string;
    reason: string;
    node: string | null;
    tag: string;
    text: string;
  }[] = [];
  const exclude = (e: Element, reason: string) => {
    if (!d.documentElement.contains(e)) return;
    actions.push({
      action: "exclude-from-composition",
      reason,
      node: e.getAttribute("data-visual-node"),
      tag: e.tagName,
      text: visibleText(e).slice(0, 160),
    });
    e.remove();
  };
  d.querySelectorAll(
    "header,nav,footer,[role=banner],[role=navigation],[role=contentinfo]",
  ).forEach((e) => exclude(e, "Chrome supplied by the Library template"));
  const main = d.querySelector("main") || d.body;
  // Store pages keep their content in <main>; what sits beside it (promo and
  // countdown bars above the header, cart drawers, popups) is store chrome.
  if (main !== d.body)
    for (let e: Element = main; e.parentElement && e !== d.body; e = e.parentElement)
      for (const sibling of [...e.parentElement.children])
        if (
          sibling !== e &&
          !sibling.matches("style,script,link,meta,noscript,template") &&
          (visibleText(sibling).trim() || sibling.querySelector("img,video,picture,svg,canvas"))
        )
          exclude(sibling, "Store chrome outside <main> (promo/countdown bar, drawer, popup)");
  // We never keep the competitor's countdowns: the template has its own urgency.
  for (const e of [...main.querySelectorAll('[id*="countdown" i],[class*="countdown" i]')])
    exclude(e, "Competitor countdown: the Library template supplies urgency");
  const metrics = new Map(bundle.snapshot.nodes.map((n) => [n.id, n]));
  // Remove dormant alternative widgets, not collapsed FAQ/accordion answers.
  for (const e of [...main.querySelectorAll("*")])
    if (
      !e.matches("style,link,meta,script") &&
      metrics.get(e.getAttribute("data-visual-node") || "")?.style.display ===
        "none" &&
      !e.closest(
        'details,[class*="faq" i],[class*="accordion" i],[class*="carousel" i],[class*="slider" i],[class*="swiper" i],[role="tabpanel"]',
      )
    )
      exclude(
        e,
        "Inactive alternative widget in this viewport (archive retained)",
      );
  // Competitors often put the whole page inside one wrapper (e.g. a single
  // Funnelish custom-HTML element holding every <section>). Descend through
  // single-child wrappers so "the hero section" is the hero, not the page
  // (safe-scissor, 2026-12-16: the whole sales page was excluded as "hero").
  const meaningful = (e: Element) =>
    !e.matches("style,script,link,meta,title,noscript") &&
    (visibleText(e).trim().length > 0 ||
      Boolean(e.querySelector("img,video,picture,svg,canvas")));
  let root: Element = main;
  for (;;) {
    const kids = [...root.children].filter(meaningful);
    if (kids.length !== 1 || !kids[0].children.length) break;
    root = kids[0];
  }
  const sectionIn = (e: Element) => {
    let n = e;
    while (n.parentElement && n.parentElement !== root) n = n.parentElement;
    return n.parentElement === root ? n : sectionOf(e);
  };
  const sections = [...root.children].filter((e) => e.tagName !== "STYLE");
  // Locate editorial start through actual headings/geometry, never competitor IDs.
  const bigText = bundle.snapshot.nodes
    .filter(
      (n) =>
        ["H1", "H2", "H3", "P", "STRONG"].includes(n.tag) &&
        n.text.length > 20 &&
        n.rect.width > 0 &&
        parseFloat(n.style["font-size"]) >= 24,
    )
    .sort((a, b) => a.rect.y - b.rect.y);
  // In the first screen the title is the LARGEST text, not the first: a promo
  // bar ("Limited Time Offer – Act Fast!", 25px) sits above the 32px title.
  const largeHeading = bigText
    .filter((n) => n.rect.y < (bigText[0]?.rect.y ?? 0) + 900)
    .sort((a, b) => parseFloat(b.style["font-size"]) - parseFloat(a.style["font-size"]) || a.rect.y - b.rect.y)[0];
  // The hero title is the first BIG heading (>=24px). A small <h1> in a
  // countdown/promo bar above it ("Limited Time Offer") is not the hero
  // (Enery Saver, 2026-12-20: the bar was dropped as "hero", the real hero
  // became feature 1 and none of the 4 template features were filled).
  const bigH1 = [...main.querySelectorAll("h1")].find((e) => {
    const n = metrics.get(e.getAttribute("data-visual-node") || "");
    return !n || (n.rect.width > 0 && parseFloat(n.style["font-size"]) >= 24);
  });
  const heading =
    bigH1 ||
    (largeHeading
      ? main.querySelector(`[data-visual-node="${largeHeading.id}"]`)
      : undefined) ||
    [...main.querySelectorAll("h2,.headline")].find(
      (e) => plain(e.textContent || "").length > 20,
    );
  const headingSection = heading ? sectionIn(heading) : undefined;
  const headingIndex = headingSection ? sections.indexOf(headingSection) : -1;
  if (headingIndex >= 0)
    for (const e of sections.slice(0, headingIndex))
      exclude(e, "Content before the editorial/hero start");
  if (page === "advertorial" && heading && headingSection) {
    let e = heading;
    while (e !== headingSection && e.parentElement) {
      for (const sibling of [...e.parentElement.children]) {
        if (sibling === e) break;
        if (sibling.tagName !== "STYLE")
          exclude(
            sibling,
            "Pre-title breadcrumb replaced by template editorial header",
          );
      }
      e = e.parentElement;
    }
  }
  if (page === "content" && headingSection) {
    // A competitor may wrap the hero and every following benefit section in one
    // custom-HTML container. Removing that wrapper deletes the whole sales page.
    // Remove only the smallest semantic block containing the hero; keep the
    // wrapper and its later sections for the library components/agent map.
    const candidates = [...headingSection.querySelectorAll("section,article")]
      .filter((e) => e !== headingSection && heading && e.contains(heading));
    const heroBlock = candidates.sort((a, b) => {
      const aa = [...a.querySelectorAll("section,article")].length;
      const bb = [...b.querySelectorAll("section,article")].length;
      return aa - bb;
    })[0];
    if (heroBlock) exclude(heroBlock, "Hero supplied by the real Library component");
    // Never remove the wrapper as a fallback. A custom-HTML competitor page can
    // put hero, features, reviews and FAQ in one container; deleting that
    // container loses the entire editorial body. The page-map reader owns the
    // semantic split when the markup has no section elements.
  }
  for (const e of [
    ...main.querySelectorAll(
      '.sticky_show_after,.sticky,[class*="site-footer" i],[class*="navbar" i]',
    ),
  ]) {
    // Funnelish marks a whole row "sticky" so its sidebar follows the scroll:
    // that row holds the article itself, not a buy bar (Liftique, 2026-12-20:
    // the whole advertorial body was dropped and only the template shell stayed).
    if (heading && e.contains(heading)) continue;
    if (e.matches(".sticky,.sticky_show_after") && visibleText(e).length > 600) continue;
    exclude(e, "Navigation/footer/sticky supplied by the Library template");
  }
  // Fixed bars of the competitor (sticky buy bar, cookie bars) carry its own
  // name/CTA; our template has its own sticky CTA (safe-scissor, 2026-12-16).
  if (page === "content")
    for (const e of [...main.querySelectorAll("[data-visual-node]")]) {
      const position = metrics.get(e.getAttribute("data-visual-node") || "")?.style.position;
      if (position === "fixed" && visibleText(e).trim())
        exclude(e, "Competitor fixed bar replaced by the Library sticky CTA");
    }
  // Bundles/offer cards ("5x PowerSave™ £200 £79.99 £16.00 per piece Buy now",
  // one card per quantity) live only in the checkout (user rule): the smallest
  // element holding 2+ priced quantity cards leaves the sales body.
  if (page === "content") {
    const prices = (e: Element) =>
      (visibleText(e).match(/[£$€]\s?\d+(?:[.,]\d{2})?|\d+(?:[.,]\d{2})?\s?(?:€|kr|zł|Kč|Ft|lei|CHF)/g) || []).length;
    // "5x PowerSave™ … £200 £79.99" cards, or "ORDER 1 · 50% OFF · £40 £19.95"
    // cards (2+ children that each carry an old and a new price).
    const bundleCards = (e: Element) => {
      const quantities = visibleText(e).match(/(?<![\d.,])\d{1,2}\s?[x×]\s?\p{L}/giu) || [];
      return (
        (quantities.length >= 2 && prices(e) >= 4) ||
        [...e.children].filter((c) => prices(c) >= 2).length >= 2
      );
    };
    const pickers = [...main.querySelectorAll("div,section")].filter(
      (e) => bundleCards(e) && ![...e.children].some(bundleCards),
    );
    for (const e of pickers) {
      // Its own short header ("Over 60,000 verified customers / Join thousands…")
      // would be left orphaned above nothing.
      const header = e.previousElementSibling;
      if (header && !header.querySelector("img,video,picture") && visibleText(header).length < 160)
        exclude(header, "Header of the removed bundle cards");
      exclude(e, "Bundle/offer cards: bundles only in the checkout");
    }
  }
  const remaining = [...root.children].filter((e) => e.tagName !== "STYLE");
  for (const e of remaining) {
    const t = visibleText(e);
    // The competitor's contact block (its own e-mail) and legal-link line: our
    // template footer has support@louvidian.com and our policies.
    if (
      page === "content" &&
      t.length < 1600 &&
      (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t) ||
        /(terms (and|&) conditions|privacy policy|shipping policy|refund policy|return policy).{0,40}(privacy|policy|disclaimer|terms)/i.test(t)) &&
      !e.querySelector('details,[class*="faq" i],[class*="accordion" i]')
    ) {
      exclude(e, "Competitor contact/legal block supplied by the Library footer");
      continue;
    }
    if (
      t.length < 1600 &&
      /copyright|all rights reserved|alle rechten voorbehouden|alla rättigheter/i.test(
        t,
      ) &&
      !e.querySelector('details,[class*="faq" i],[class*="accordion" i]')
    )
      exclude(e, "Legal footer supplied by the Library template");
  }
  let sidebar: string | undefined;
  if (page === "advertorial") {
    const byId = new Map(bundle.snapshot.nodes.map((n) => [n.id, n]));
    for (const row of [...main.querySelectorAll(".section_row")]) {
      const cols = [...row.children].filter((e) =>
        e.classList.contains("row-column"),
      );
      if (cols.length !== 2) continue;
      const metrics = cols.map((e) => ({
        e,
        n: byId.get(e.getAttribute("data-visual-node") || ""),
      }));
      const ordered = metrics.sort(
        (a, b) => (b.n?.rect.width || 0) - (a.n?.rect.width || 0),
      );
      if (
        heading &&
        row.contains(heading) &&
        ordered[0].n &&
        ordered[1].n &&
        ordered[0].n.rect.width > ordered[1].n.rect.width * 1.5
      ) {
        sidebar = ordered[1].e.getAttribute("data-visual-node") || undefined;
        exclude(ordered[1].e, "Sidebar supplied by the real Library component");
        (ordered[0].e as HTMLElement).style.width = "100%";
      }
    }
  }
  return { doc: d, main, actions, sidebar };
}

/** Real company contact printed in the Library sales footer (the operating
 *  entity behind every store); fixed pages only carry placeholders. */
export function templateContact(html: string) {
  const text = parseHTML(html).document.body?.textContent || "";
  const address = text.match(/📍\s*([^\n📍]{6,80}?)\s*(?:\n|E-mail|$)/)?.[1]?.trim();
  const email = (text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || []).find(
    (e) => !/@STORE/i.test(e) && !/\.(png|jpe?g|webp|gif|svg)$/i.test(e),
  );
  return { address: address && !/^LOCATION$/.test(address) ? address : undefined, email };
}

/** Hide the unsupported counter together with its otherwise empty decorative shell. */
export function hideTemplateViewCounters(d: Document) {
  for (const label of [...d.querySelectorAll('p,span')]) {
    if (label.closest('[data-composition-scope]') || label.querySelector('[data-funnel-block],[data-funnel-text]')) continue;
    if (!/^\d[\d.,]*\s+(?:miljoen|million)\s+views(?:\s+op\s+facebook)?$/i.test(visibleText(label).trim())) continue;
    hideOptional(label);
    let shell = label.closest('[data-hidden-template-sample]') || label;
    for (let parent = shell.parentElement; parent && !/^(BODY|HTML|HEADER|NAV|MAIN|SECTION|ASIDE|FOOTER)$/.test(parent.tagName); parent = parent.parentElement) {
      const remainder = parent.cloneNode(true) as Element;
      remainder.querySelectorAll('[data-hidden-template-sample],style,script').forEach(e => e.remove());
      const text = plain(remainder.textContent || '').replace(/^(?:f\s*)?(?:op\s+)?facebook$|^f$/i, '').trim();
      if (text || remainder.querySelector('a[href],button,input,select,textarea,video,iframe,[data-funnel-text],[data-funnel-block]')) break;
      const otherImage = [...remainder.querySelectorAll('img,svg')].some(image => {
        const identity = ['src','data-src','alt','aria-label'].map(a => image.getAttribute(a) || '').join(' ');
        return !/facebook/i.test(identity);
      });
      if (otherImage) break;
      shell = parent;
    }
    (shell as HTMLElement).style.display = 'none';
    shell.setAttribute('data-hidden-template-sample', 'true');
  }
}

function authorizedTemplateText(d: Document, p: CompositionProduct) {
  // Zero amounts in the cart are template samples in dollars; show the store currency.
  const zero =
    p.currency === "EUR" || /€/.test(p.price || "") ? "€0,00" : p.currency === "GBP" || /£/.test(p.price || "") ? "£0.00" : "";
  const walker = d.createTreeWalker(d.body, 4);
  let n: Node | null;
  while ((n = walker.nextNode())) {
    if (n.parentElement?.closest("style,script")) continue;
    n.nodeValue = (n.nodeValue || "")
      .replace(/\binfo@STORE(?:[ _]?NAME)?\.com\b/gi, (value) => p.storeEmail || value)
      .replace(/(📍\s*)LOCATION\b/g, (value, pin) => (p.storeAddress ? pin + p.storeAddress : value))
      .replace(/\$\s?0\b(?![.,]\d)/g, (value) => zero || value)
      .replace(/product[ _]?name/gi, () => p.productName)
      // Fixed pages label offers as "3 x Product™": the bare token is the name slot.
      .replace(/\bProduct(?=™)/g, () => p.productName)
      .replace(/store[ _]?name/gi, (value) => p.storeName || value);
  }
  // Template view counters are examples, not evidence about the new product.
  hideTemplateViewCounters(d);
}
/** The hero's trust line is the template's own row (stars, "Uitstekend 4,8",
 *  "13.591 Beoordelingen") with the competitor's score and count: on Enery Saver and
 *  Signals Remover (2026-12-20) the user removed our Trustpilot card and put this row
 *  back by hand, the quote going into the template's testimonial card below the CTA.
 *  Without a score or a count of the competitor (or the product profile) it stays hidden. */
function fillHeroTrust(
  d: Document,
  p: CompositionProduct,
  source: PageCapture,
  components: Record<string, any>,
  branded: boolean,
) {
  const slot = d.querySelector(components.heroTrustSlot || "__missing_slot__");
  if (!slot) return;
  const proof = sourceProof(source);
  const rating = (branded && p.heroRating) || proof.rating,
    count = (branded && p.heroReviewCount) || proof.count;
  if (!rating && !count) {
    (slot as HTMLElement).style.display = "none";
    slot.setAttribute("data-hidden-template-sample", "true");
    return;
  }
  const decimal = /^en\b/i.test(p.locale || "") ? "." : ",";
  const digits = count.replace(/\D/g, "");
  const shownCount = digits ? new Intl.NumberFormat(p.locale || "nl-NL").format(Number(digits)) + (/\+/.test(count) ? "+" : "") : "";
  for (const e of [...slot.querySelectorAll("p,span,strong,h1,h2,h3,h4")]) {
    if (e.querySelector("p,span,strong")) continue;
    const t = e.textContent || "";
    if (/\d[.,]\d/.test(t) && !/\d{3}/.test(t)) {
      if (rating) e.textContent = t.replace(/\d[.,]\d/, rating.replace(/[.,]/, decimal));
      else hideOptional(e);
    } else if (/\d[\d.,]*\d{3}/.test(t)) {
      if (shownCount) e.textContent = t.replace(/\d[\d.,]*\d{3}\+?/, shownCount);
      else hideOptional(e);
    }
  }
}

/** The competitor's aggregate score ("4,8/5") and review count, when it states them. */
function sourceProof(source: PageCapture) {
  const proof = source.blocks.find((b) => /\d[.,]\d\s*\/\s*5/.test(plain(b.source))),
    proofText = proof ? plain(proof.source) : "",
    countBlock = source.blocks.find((b) =>
      /\d[\d.,\s]*\d\s*(?:reviews|beoordelingen|recensies|bewertungen|avis|anmeldelser|recensioner|arvostelua|opiniones|recensioni|avaliações)\b/i.test(plain(b.source)),
    );
  // "Excellent ⭐ 4.8 | 13,420 reviews" (Liftique, 2026-12-20): the count is the number
  // right before the word, never the first number of the line ("4.8" became "48"),
  // and a lone score ≤5 in that line is the rating even without "/5".
  const countText = countBlock ? plain(countBlock.source) : "";
  const lineRating = countText.match(/(?<![\d.,])([0-5][.,]\d)(?![\d.,]*\d{3})(?!\d)/)?.[1] || "";
  return {
    rating: proofText.match(/(\d[.,]\d)\s*\/\s*5/)?.[1] || lineRating,
    count:
      proofText.split(/\/\s*5/)[1]?.match(/\d[\d.,\s]*\d/)?.[0]?.trim() ||
      countText.match(/(\d[\d.,\s]*\d)\+?\s*(?:reviews|beoordelingen|recensies|bewertungen|avis|anmeldelser|recensioner|arvostelua|opiniones|recensioni|avaliações)\b/i)?.[1] || "",
  };
}

/**
 * The template's own reviews block on the Sales Page (heading, score line and three
 * cards: photo, flag, name, Trustpilot, text), added to the template on 2026-12-18.
 * The user's rule: it shows the competitor's reviews. Its first three reviews, already
 * read into our reviews component in the body (names, texts, photos, market flags,
 * bound to the competitor's blocks for the translation), move into the three cards and
 * leave that component, so no review shows twice; the flags are the target market's.
 * Score and count: the product
 * profile's, else the competitor's, else the template's line stays. Without competitor
 * reviews the block is hidden (no sample "TEXT" cards).
 */
export function fillTopReviews(
  d: Document,
  main: Element,
  config: { block?: string; summary?: string; cards?: string[] } | undefined,
  p: Pick<CompositionProduct, "heroRating" | "heroReviewCount">,
  source: PageCapture,
  flags: string[] = [],
) {
  const block = config?.block ? d.querySelector(config.block) : null;
  if (!block) return null;
  const hideSample = (e: Element) => {
    e.setAttribute("style", (e.getAttribute("style") || "").replace(/;?\s*display\s*:[^;]*/gi, "") + ";display:none !important");
    e.setAttribute("data-hidden-template-sample", "true");
  };
  // The competitor's review cards, in either of our components: the Library
  // "reviews" cards (code) or the "testimonials" component (AI plan).
  const found: { name: Element; text: Element | null; photo: Element | null; flag: Element | null; card: Element; group: Element }[] = [];
  for (const root of [main, d.body]) {
    for (const group of root.querySelectorAll('[data-library-adapted="reviews"]'))
      for (const box of group.querySelectorAll(".el-615211 > .container-box")) {
        const name = box.querySelector('[data-component-field^="f"]');
        const n = Number(name?.getAttribute("data-component-field")?.slice(1));
        if (!name || !n) continue;
        found.push({ name, text: box.querySelector(`[data-component-field="f${n + 1}"]`), photo: box.querySelector(`img[data-component-image="i${n - 3}"]`), flag: box.querySelector(`img[data-component-image="i${n - 2}"]`), card: box, group });
      }
    for (const group of root.querySelectorAll('[data-library-component="testimonials"]')) {
      const names: Element[] = [];
      for (let k = 0; group.querySelector(`[data-component-field="f${5 + 2 * k}"]`); k++) names.push(group.querySelector(`[data-component-field="f${5 + 2 * k}"]`)!);
      names.forEach((name, k) => {
        if (name.closest("[data-hidden-template-sample]") || !(name.textContent || "").trim()) return;
        // The card: the largest box around the name that holds no other card's name.
        let card = name;
        while (card.parentElement && card.parentElement !== group && !names.some((o) => o !== name && card.parentElement!.contains(o))) card = card.parentElement;
        found.push({ name, text: group.querySelector(`[data-component-field="f${6 + 2 * k}"]`), photo: group.querySelector(`img[data-component-image="i${4 * k}"]`), flag: group.querySelector(`img[data-component-image="i${4 * k + 1}"]`), card, group });
      });
    }
  }
  for (let i = found.length - 1; i >= 0; i--) if (found.findIndex((r) => r.name === found[i].name) !== i) found.splice(i, 1);
  if (!found.length) {
    hideSample(block);
    return { cards: 0 };
  }
  const copy = (target: Element | null, from: Element | null) => {
    if (!target || !from) return;
    target.innerHTML = from.innerHTML;
    for (const a of [...from.attributes]) if (a.name.startsWith("data-funnel-")) target.setAttribute(a.name, a.value);
  };
  const shown = (e: Element | null) => Boolean(e && !e.closest("[data-hidden-template-sample]"));
  const image = (target: Element | undefined, from: Element | null, cover: boolean) => {
    if (!target) return;
    const src = from?.getAttribute("data-src") || from?.getAttribute("src") || "";
    // A competitor photo is either a URL or a page media (data-funnel-media, resolved later).
    if (!shown(from) || (!from!.getAttribute("data-funnel-media") && (!src || src.startsWith("data:"))))
      return hideSample(target.closest(".element-wrapper") || target);
    for (const a of ["srcset", "data-src", "data-srcset"]) target.removeAttribute(a);
    target.setAttribute("src", src);
    for (const a of [...from!.attributes]) if (a.name.startsWith("data-funnel-")) target.setAttribute(a.name, a.value);
    if (cover) (target as HTMLElement).style.objectFit = "cover";
  };
  const cards = (config?.cards || []).map((s) => block.querySelector(s));
  const used = new Set<Element>();
  let moved = 0;
  cards.forEach((card, k) => {
    if (!card) return;
    const review = found[k];
    if (!review) return hideSample(card);
    copy(card.querySelector("h1,h2,h3,h4"), review.name);
    copy(card.querySelector("p"), review.text);
    const [photo, flag] = [...card.querySelectorAll("img")];
    image(photo, review.photo, true);
    // Flags of the target market (the user's rule), like our reviews cards.
    if (flag && flags.length) {
      for (const a of ["srcset", "data-src", "data-srcset"]) flag.removeAttribute(a);
      flag.setAttribute("src", "project:" + flags[k % flags.length]);
    } else image(flag, review.flag, false);
    review.card.remove();
    used.add(review.group);
    moved++;
  });
  // A component left without cards goes (its heading named reviews that moved up).
  let left = 0;
  for (const group of used) {
    const rest = found.filter((r) => r.group === group && r.card.isConnected).length;
    left += rest;
    if (!rest) group.remove();
    else if (rest < 3) group.querySelector(".el-615211")?.setAttribute("data-partial-row", "");
  }
  // Score line: "… <strong>4,8/5</strong> … <strong>dan 12.220 tevreden klanten</strong>".
  const proof = sourceProof(source);
  const rating = p.heroRating || proof.rating, count = p.heroReviewCount || proof.count;
  const strongs = config?.summary ? [...(block.querySelector(config.summary)?.querySelectorAll("strong") || [])] : [];
  if (rating && strongs[0]) strongs[0].textContent = strongs[0].textContent!.replace(/\d[.,]\d/, rating);
  if (count && strongs[1]) strongs[1].textContent = strongs[1].textContent!.replace(/\d[\d.,\s]*\d/, count);
  return { cards: moved, left, rating: rating || null, count: count || null };
}

/** Quotation marks used to open testimonials across our markets (incl. „ and «). */
const opensQuote = (s: string) => /^["“”„«‹'‘]/.test(s);
/** A price or a saving ("Save €23.95", "Bespaar 12,00 €"): offer text, never a benefit. */
const MONEY = /[€$£]\s?\d|\d[\d.,]*\s?(?:€|kr\b|zł|eur\b)/i;
/** The offer's saving alone ("Bespaar € 23,95"); "Bespaar tot € 180 per maand op elektriciteit" is a benefit. */
const offerLine = (text: string) =>
  MONEY.test(text) && text.replace(new RegExp(MONEY.source + "[\\d.,]*", "gi"), " ").split(/\s+/).filter((w) => /\p{L}/u.test(w)).length <= 2;
/** First-person words of a customer comment, in the competitor languages we meet. */
const FIRST_PERSON = /\b(?:I|I've|I'm|my|me|ik|mijn|mij|ich|mein|meine|mir|mich|j'ai|mon|mes|yo|mis|io|eu|meu|minha|jag|mitt|jeg|minä|mój|moja)\b/i;
const priceText =
  /^\s*(?:[-–]?\s*(?:[€$£]\s?\d[\d.,]*|\d[\d.,]*\s?(?:kr|:-|€|eur|sek|nok|dkk|zł|kč|ft|chf|lei|\$|£))\s*){1,2}$/i;
/** Hero facts read from the competitor's own hero, in DOM order. Never invented. */
export interface SourceHero {
  usps: TextBlock[];
  /** The sentence under an <h1> that is only the product name: the hero promise. */
  promise?: TextBlock;
  /** Title + description pairs that share one list item in the source
   *  (e.g. <li><strong>Built to last</strong> <span>Hardened steel tip.</span></li>):
   *  one USP slot each, never one slot per fragment. */
  uspGroups?: TextBlock[][];
  price?: TextBlock;
  cta?: TextBlock;
  /** Further lines inside the same competitor button ("+ free test glass →"). */
  ctaExtra?: TextBlock[];
  caption?: TextBlock;
  discountPercent?: number;
  /** The first offer of a bundle picker ("Buy 1 · 50% OFF · €33,99 · ~~€76,95~~"):
   *  plain price text from <div>s the text blocks never cover. Numbers only. */
  offer?: { price: string; compareAt?: string };
  /** The competitor's other hero gallery pictures (captured URLs), first one excluded. */
  gallery?: string[];
  /** A real customer comment from the competitor page, when none is quoted. */
  review?: TextBlock;
  reviewPhoto?: string;
  /** Reviewer names printed in the competitor's review cards, by quote block id. */
  reviewers?: Record<string, string>;
}
/** "Linda M., 65 · ✓ Verified" → "Linda M., 65": the reviewer line of a card. */
export function reviewerName(text: string) {
  const line = text.replace(/\s+/g, " ").split(/\s[·•|–-]\s|✓|✔/)[0].trim();
  return /^\p{Lu}[\p{L}'-]+(?: \p{Lu}[\p{L}'-]*\.?){0,2}(?:,\s*\d{2})?$/u.test(line) && line.length <= 40 ? line : "";
}
/** The reviewer of a quote: the short name line in the same card. */
export function sourceReviewer(quote: Element) {
  let card: Element | null = quote.parentElement;
  for (let up = 0; card && up < 4; up++, card = card.parentElement) {
    if (!/^(DIV|LI|ARTICLE|FIGURE|BLOCKQUOTE)$/.test(card.tagName)) continue;
    for (const e of [...card.querySelectorAll("*")]) {
      if (e === quote || quote.contains(e) || e.contains(quote) || e.children.length > 2) continue;
      const name = reviewerName(e.textContent || "");
      if (name) return name;
    }
  }
  return "";
}
/** "…with SafePro X." at the end of a heading, when that name is the source
 *  brand (repeated elsewhere on the page). Our template already prints the
 *  product name before the "|", so keeping it would repeat the brand. */
export function promiseWithoutBrand(html: string, blocks: TextBlock[]) {
  const match = html.match(
    /(?:\s|&#160;|&nbsp;)+(?:with|met|mit|avec|con|com|med|z)(?:\s|&#160;|&nbsp;)+((?:<[^>]+>)*[A-Z][\w-]*(?:(?:\s|&#160;|&nbsp;)+[A-Z0-9][\w-]*){0,2}(?:<\/[^>]+>)*)[™®]?[.!]?\s*$/,
  );
  if (!match) return html;
  const name = plain(match[1].replace(/&#160;|&nbsp;/g, " ")).trim();
  const uses = blocks.filter((b) => plain(b.source.replace(/&#160;|&nbsp;/g, " ")).includes(name)).length;
  return uses >= 3 ? html.slice(0, match.index) : html;
}
export function sourceHeroFacts(region: Element, blocks: TextBlock[]): SourceHero {
  const element = (b: TextBlock) =>
    region.querySelector(
      b.textNode !== undefined
        ? `[data-funnel-text~="${b.id}"]`
        : `[data-funnel-block="${b.id}"]`,
    );
  const order = new Map([...region.querySelectorAll("*")].map((e, i) => [e, i]));
  const located = blocks
    .filter((b) => b.kind === "html")
    .map((b) => ({ b, e: element(b) }))
    .filter((x): x is { b: TextBlock; e: Element } => Boolean(x.e))
    .sort(
      (x, y) =>
        order.get(x.e)! - order.get(y.e)! ||
        // Text nodes of one element keep their order in that element.
        (x.b.textNode ?? 0) - (y.b.textNode ?? 0),
    );
  // A class names a button ("btn", "btn-v2", "add-btn"), not a theme setting
  // such as <body class="link-btns--arrow action-btns--center">, which would
  // make every element of the page look like it sits inside a button.
  const buttonClass = (e: Element) =>
    !/^(HTML|BODY|MAIN|SECTION|ARTICLE|HEADER|FOOTER)$/.test(e.tagName) &&
    String(e.getAttribute("class") || "")
      .split(/\s+/)
      .some((c) => /^(?:btn|button)(?:[-_]|$)|[-_](?:btn|button)$/i.test(c));
  const closestButtonClass = (e: Element) => {
    for (let x: Element | null = e; x; x = x.parentElement) if (buttonClass(x)) return x;
    return null;
  };
  const isCta = (e: Element) =>
    Boolean(e.closest('a.btn,a.btn-v2,button,[role=button],a[class*="button" i],a[class*="cta" i]') || closestButtonClass(e));
  const ctaHost = (e: Element) =>
    e.closest('a,button,[role=button]') || closestButtonClass(e);
  const headline = located.findIndex((x) => x.b.role === "headline");
  const ctaIndex = located.findIndex((x, i) => i > headline && isCta(x.e));
  const facts: SourceHero = { usps: [] };
  // A product page's <h1> is often the bare product name (repeated in the
  // photos' alt texts); the promise is then the sentence right below it.
  if (headline >= 0) {
    const title = plain(located[headline].b.source);
    // Identical alt texts share one block, so count the elements carrying it.
    const repeats = [...region.querySelectorAll("[alt],[title],[aria-label]")].filter((e) =>
      ["alt", "title", "aria-label"].some((a) => (e.getAttribute(a) || "").trim() === title),
    ).length;
    const next = located[headline + 1];
    if (
      repeats >= 3 &&
      next &&
      (ctaIndex < 0 || headline + 1 < ctaIndex) &&
      !isCta(next.e) &&
      next.b.textNode === undefined &&
      !opensQuote(plain(next.b.source)) &&
      plain(next.b.source).length >= 20 &&
      plain(next.b.source).length <= 200
    )
      facts.promise = next.b;
  }
  // One USP per source item: a list item, or the element whose text the
  // parser split into several text nodes ("Clears Tar ", "&", " Mucus Buildup").
  const items = new Map<Element, TextBlock[]>();
  for (const [i, { b, e }] of located.entries()) {
    const text = plain(b.source);
    if (i <= headline || b === facts.promise) continue;
    // Captions of the hero video/photo (an expert's name) are not benefits.
    if (e.closest("figure,figcaption")) continue;
    if (!facts.price && priceText.test(text)) {
      facts.price = b;
      const numbers = (text.match(/\d[\d.,]*/g) || []).map((n) =>
        Number(n.replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".")),
      );
      const struck = e.querySelector("s,del,strike") || e.closest("s,del,strike");
      if (numbers.length === 2 && struck) {
        const [low, high] = [Math.min(...numbers), Math.max(...numbers)];
        if (high > low) facts.discountPercent = Math.round((1 - low / high) * 100);
      }
      continue;
    }
    if (ctaIndex >= 0 && i === ctaIndex) facts.cta = b;
    else if (ctaIndex >= 0 && i > ctaIndex && facts.cta && ctaHost(e) && ctaHost(e) === ctaHost(located[ctaIndex].e))
      (facts.ctaExtra ||= []).push(b);
    else if (ctaIndex >= 0 && i > ctaIndex && !facts.caption && !isCta(e) && text.length < 90 && text.length >= 8)
      facts.caption = b;
    else if ((ctaIndex < 0 || i < ctaIndex) && !isCta(e)) {
      const li = e.closest("li");
      const item = li && region.contains(li) ? li : e;
      if (!items.has(item)) items.set(item, []);
      items.get(item)!.push(b);
    }
  }
  const itemText = (parts: TextBlock[]) => plain(parts.map((b) => b.source).join(""));
  let usable = [...items.entries()].filter(([, parts]) => {
    const text = itemText(parts);
    return !opensQuote(text) && text.length >= 8 && text.length <= 140 && !offerLine(text);
  });
  // Benefits come as a run of sibling items (pills in one grid, bullets in one
  // list). With such a run, stock, shipping and countdown lines are not USPs.
  const siblings = new Map<Element | null, typeof usable>();
  for (const entry of usable) {
    const parent = entry[0].parentElement;
    if (!siblings.has(parent)) siblings.set(parent, []);
    siblings.get(parent)!.push(entry);
  }
  const run = [...siblings.values()]
    .filter((entries) => entries.length >= 2)
    .sort((a, b) => b.length - a.length)[0];
  if (run) usable = run;
  for (const [, parts] of usable)
    for (const b of parts) if (!facts.usps.includes(b)) facts.usps.push(b);
  if (usable.some(([, parts]) => parts.length > 1))
    facts.uspGroups = usable.map(([, parts]) => parts);
  // A percentage the competitor states itself (e.g. on the CTA) wins over arithmetic.
  const stated = [facts.cta, facts.caption, ...located.map((x) => x.b)]
    .map((b) => b && plain(b.source).match(/(?<!\d)(\d{1,2})\s?%/))
    .find(Boolean);
  if (facts.discountPercent && stated) facts.discountPercent = Number(stated[1]);
  if (!facts.price) facts.offer = sourceOffer(region, facts);
  return facts;
}
/** The first priced option of the hero (a bundle picker's "Buy 1"), with its
 *  struck-through price and the discount it states. Never a computed price. */
export function sourceOffer(region: Element, facts: SourceHero) {
  const own = (e: Element) =>
    [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent || "").join("").replace(/\s+/g, " ").trim();
  const was = (e: Element) =>
    /compare|full|was|old|regular|strike|before/i.test(String(e.getAttribute("class") || "")) ||
    Boolean(e.closest("s,del,strike"));
  const prices = [...region.querySelectorAll('[class*="price" i]')].filter(
    (e) => !e.closest("select,option,script,style,[hidden]") && priceText.test(own(e)),
  );
  const now = prices.find((e) => !was(e));
  if (!now) return undefined;
  // The option holding this price: the nearest ancestor with a struck price too.
  let option: Element | null = now.parentElement;
  for (let up = 0; option && up < 4 && !prices.some((p) => was(p) && option!.contains(p)); up++)
    option = option.parentElement;
  const compare = option ? prices.find((p) => was(p) && option!.contains(p)) : undefined;
  const offer = { price: own(now), ...(compare ? { compareAt: own(compare) } : {}) };
  // The whole option (title, "50% OFF" label, prices): widest ancestor that
  // still holds no other option's current price.
  let whole = option;
  while (whole?.parentElement && region.contains(whole.parentElement) &&
    !prices.some((p) => p !== now && !was(p) && whole!.parentElement!.contains(p)))
    whole = whole.parentElement;
  // Text pieces joined with spaces: "Buy 1" + "50% OFF" is not "Buy 150% OFF".
  const words: string[] = [];
  if (whole) {
    const walker = whole.ownerDocument.createTreeWalker(whole, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) words.push(n.textContent || "");
  }
  const percent = words.join(" ").match(/(?<!\d)(\d{1,2})\s?%/);
  if (percent) facts.discountPercent = Number(percent[1]);
  else if (compare) {
    const value = (t: string) => Number((t.match(/\d[\d.,]*/)?.[0] || "").replace(/[.,](?=\d{3}\b)/g, "").replace(",", "."));
    const [low, high] = [value(offer.price), value(compare ? own(compare) : "")];
    if (high > low && low > 0) facts.discountPercent = Math.round((1 - low / high) * 100);
  }
  return offer;
}
/** A bare add-to-cart button says less than the template's own offer CTA. */
const genericCta = (b?: TextBlock) =>
  Boolean(b) && /^(?:add to (?:cart|bag|basket)|buy (?:it )?now|shop now|order now|in (?:de )?winkelwagen|toevoegen aan (?:de )?winkelwagen|in den warenkorb|ajouter au panier)$/i.test(plain(b!.source).trim());
const decodeText = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
/** One USP line from one source item: a single block, text the parser split
 *  at an entity (kept as the same adjacent text nodes, so a re-parse finds
 *  them at these indices), or a title + description pair. */
export function fillUspLine(e: Element, group: TextBlock[]) {
  if (group.length === 1) return fillFromBlock(e, group[0]);
  e.replaceChildren();
  if (group.every((part) => part.textNode !== undefined)) {
    group.forEach((part, index) => {
      let text = decodeText(part.source).replace(/\s+/g, " ");
      if (index === 0) text = text.trimStart();
      if (index === group.length - 1) text = text.trimEnd();
      e.append(e.ownerDocument.createTextNode(text));
      e.setAttribute("data-funnel-text-" + part.id, String(index));
    });
    e.setAttribute("data-funnel-text", group.map((part) => part.id).join(" "));
    (e as HTMLElement).style.whiteSpace = "normal";
    return;
  }
  group.forEach((part, index) => {
    const piece = e.ownerDocument.createElement(index ? "span" : "strong");
    fillFromBlock(piece, part);
    if (index) e.append(e.ownerDocument.createTextNode(" "));
    e.append(piece);
  });
}
/** Put a source text block into an existing template node, keeping its markup. */
function fillFromBlock(target: Element, block: TextBlock) {
  if (block.textNode !== undefined) {
    // Source indentation ("\n    Restores Easy Breathing\n  ") would print as
    // empty lines in the template's white-space: break-spaces paragraphs.
    target.textContent = decodeText(block.source).replace(/\s+/g, " ").trim();
    (target as HTMLElement).style.whiteSpace = "normal";
    target.setAttribute("data-funnel-text", block.id);
    target.setAttribute("data-funnel-text-" + block.id, "0");
  } else {
    target.innerHTML = block.source;
    target.setAttribute("data-funnel-block", block.id);
  }
}

/** Localize the existing template UI when the destination is not Dutch.
 * Source copy and already bound fields retain their original cache keys. */
export function templateTranslationBlocks(root: Element, locale: string, blocks: TextBlock[]) {
  if (/^nl(?:-|$)/i.test(locale)) return;
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  let node: Node | null;
  const candidates: Node[] = [];
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || parent.closest('style,script,noscript,[data-composition-scope],[data-hidden-template-sample],[data-funnel-block],[data-funnel-text]')) continue;
    candidates.push(node);
  }
  for (const node of candidates) {
    const parent = node.parentElement!;
    const source = (node.nodeValue || '').replace(/\s+/g,' ').trim();
    const monetary=/^[\d\s.,€$£¥]+\s*(?:kr|[A-Z]{3})?$/i;
    if (!/[\p{L}]{2}/u.test(source) || /^[\w.+-]+@[\w.-]+\.[a-z]+$/i.test(source) || monetary.test(source) || monetary.test((parent.textContent||'').trim())) continue;
    // Keep a direct-text marker stable after serializing and parsing HTML:
    // linkedom splits entity-encoded non-breaking spaces into sibling nodes.
    node.nodeValue=(node.nodeValue||'').replace(/\s+/g,' ');
    const id = 'ui' + sha(source);
    const index = [...parent.childNodes].findIndex(child => child === node);
    const ids = (parent.getAttribute('data-funnel-text') || '').split(/\s+/).filter(Boolean);
    if (!ids.includes(id)) ids.push(id);
    parent.setAttribute('data-funnel-text', ids.join(' '));
    parent.setAttribute('data-funnel-text-' + id, String(index));
    if (!blocks.some(b => b.id === id)) blocks.push({id,source,kind:'html',section:'template-ui',textNode:index});
  }
}
/** Hide an optional template element (sample scarcity/urgency/price) without data. */
/** A row (icon box + text box) whose text was hidden would still show its icon
 *  (an empty ✓ for USP 4–5, an empty red discount pill): hide the whole row. */
function hideIconOnlyRows(root: Element) {
  const shownText = (e: Element): string =>
    // Funnelish elements still carry their own <style> here: CSS is not text.
    e.matches("style,script") || e.closest("[data-hidden-template-sample]") || (e as HTMLElement).style?.display === "none"
      ? ""
      : [...e.childNodes]
          .map((n) => (n.nodeType === 3 ? n.textContent || "" : n.nodeType === 1 ? shownText(n as Element) : ""))
          .join("");
  for (const hidden of [...root.querySelectorAll("[data-hidden-template-sample]")]) {
    const container = hidden.closest(".container-box")?.parentElement;
    if (!container?.matches(".container") || !root.contains(container)) continue;
    if (shownText(container).trim()) continue;
    const wrapper = (container.closest(".element-wrapper") || container) as HTMLElement;
    if (wrapper.hasAttribute("data-hidden-template-sample")) continue;
    wrapper.style.display = "none";
    wrapper.setAttribute("data-hidden-template-sample", "true");
  }
}
/** "93% verkocht" of the template stock bar, in the market language. */
const SOLD: Record<string, string> = { nl: "verkocht", de: "verkauft", en: "sold", fr: "vendu", es: "vendido", it: "venduto", pt: "vendido", sv: "sålt", da: "solgt", nb: "solgt", no: "solgt", fi: "myyty", pl: "sprzedane" };
function hideOptional(e: Element | null | undefined) {
  const wrapper = (e?.closest(".element-wrapper") || e) as HTMLElement | null;
  if (wrapper) {
    wrapper.style.display = "none";
    wrapper.setAttribute("data-hidden-template-sample", "true");
  }
}

/** The Library's sample expert recommendation is not product evidence. */
export function hideUnprovenSidebarRecommendation(sidebar: Element) {
  for(const e of sidebar.querySelectorAll('p'))
    if(/Aanbevolen\s+door\s+(?:experts|specialisten|professionals)/i.test(e.textContent||'')&&!e.matches('[data-funnel-block],[data-funnel-text]')&&!e.querySelector('[data-funnel-block],[data-funnel-text]')) hideOptional(e);
}

export function fillHero(
  hero: Element,
  p: CompositionProduct,
  source: PageCapture,
  typography: Record<string, string> = {},
  facts: SourceHero = { usps: [] },
) {
  const sourceHeading =
    facts.promise ||
    source.blocks.find((b) => b.kind === "html" && b.role === "headline");
  const heading =
    p.heroHeading ||
    plain(
      facts.promise?.source ||
        source.blocks.find((b) => b.role === "headline")?.source ||
        p.productName,
    );
  const leaves = [...hero.querySelectorAll("*")].filter(
    (e) => !e.children.length,
  );
  const headline = [...hero.querySelectorAll("p,h1,h2")].find((e) =>
    /Function\/Promise|Pain-point solution/i.test(e.textContent || ""),
  );
  if (headline) {
    const [label, ...rest] = heading.split("|");
    const brandSlot = [...headline.querySelectorAll("strong")].find(e => /ProductName/i.test(e.textContent || ""));
    const promiseSlot = [...headline.querySelectorAll("span")].find(e => /Function\/Promise/i.test(e.textContent || ""));
    // Only when the competitor title is a bare promise; a title that already
    // reads "Brand | promise" keeps its own structure (Kalmera, Liviara).
    const promiseFromSource = !p.heroHeading && Boolean(sourceHeading && brandSlot && promiseSlot) &&
      !plain(sourceHeading!.source).includes("|");
    if (promiseFromSource) {
      // Keep the template's "Product™ | Promise" headline: our product name in
      // its slot, the competitor's promise as the translatable part.
      brandSlot!.textContent = p.productName;
      for (const strong of [...headline.querySelectorAll("strong")])
        if (/^\s*Product\s*$/.test(strong.textContent || "")) strong.textContent = " ";
      sourceHeading!.source = promiseWithoutBrand(sourceHeading!.source, source.blocks);
      promiseSlot!.innerHTML = sourceHeading!.source;
      promiseSlot!.setAttribute("data-funnel-block", sourceHeading!.id);
    } else if (brandSlot && promiseSlot && rest.length) {
      brandSlot.textContent = label.trim().replace(/[™®]$/, "");
      promiseSlot.textContent = rest.join("|").trim();
      for (const strong of [...headline.querySelectorAll("strong")]) {
        if (strong !== brandSlot && /^\s*Product\s*$/.test(strong.textContent || "")) strong.textContent = " ";
        else if (strong.textContent === " " && strong.previousSibling?.textContent?.includes("|"))
          strong.replaceWith(strong.ownerDocument.createTextNode(" "));
      }
    } else headline.innerHTML = rest.length
      ? "<strong>" +
        esc(label.trim()) +
        "</strong> | " +
        esc(rest.join("|").trim())
      : esc(heading);
    if (!p.heroHeading && sourceHeading && !promiseFromSource) {
      headline.innerHTML = sourceHeading.source;
      headline.setAttribute("data-funnel-block", sourceHeading.id);
    }
    if (p.heroHeadingRichText) headline.innerHTML = inlineField(p.heroHeadingRichText);
  }
  const usp = [...hero.querySelectorAll("p")].filter((e) =>
    /^USP[1-5]|^Klinisch OR|^Geen resultaat\?/i.test(
      (e.textContent || "").trim(),
    ),
  );
  // The template's own last line ("Geen resultaat? Geld terug!") is our
  // guarantee: shown unless the competitor has a fifth hero USP of its own
  // (Signals Remover, 2026-12-20: the user put "Recommended by dermatologists" there).
  const guarantee = (e: Element) => /^Geen resultaat\?/i.test((e.textContent || "").trim());
  let sourceSlot = 0;
  usp.forEach((e, i) => {
    if (typography.uspFontFamily)
      (e as HTMLElement).style.fontFamily = typography.uspFontFamily;
    if (p.heroUsps?.[i]) e.textContent = p.heroUsps[i];
    else if (guarantee(e) && !(facts.uspGroups ? facts.uspGroups[sourceSlot] : facts.usps[sourceSlot])) return;
    else {
      // The competitor's own hero USPs (between headline and CTA) come first;
      // ✔-prefixed lines elsewhere (e.g. a final offer box) are only a fallback.
      const slot = sourceSlot++;
      const group = facts.uspGroups?.[slot];
      if (group && group.length > 1) return fillUspLine(e, group);
      if (facts.uspGroups && !group) return hideOptional(e);
      const b =
        facts.usps.length
          ? (facts.uspGroups ? group![0] : facts.usps[slot])
          : source.blocks.filter(
              (b) => b.kind === "html" && b.role === "usp",
            )[slot];
      if (b) {
        fillFromBlock(e, b);
        for (const span of [...e.querySelectorAll("span")])
          if (/^[✔✓☑✅]$/.test(visibleText(span)))
            (span as HTMLElement).style.display = "none";
      } else hideOptional(e);
    }
  });
  // Template sample offer values are only kept when replaced by approved
  // parameters or by the competitor's own hero facts; otherwise they are hidden.
  for (const e of leaves) {
    const t = (e.textContent || "").trim();
    if (/^€\s*60[,.]00$/.test(t)) {
      if (p.compareAtPrice) e.textContent = p.compareAtPrice;
      else if (!p.price && facts.price) (e as HTMLElement).style.display = "none"; // source block carries both prices
      else if (!p.price && facts.offer?.compareAt) e.textContent = facts.offer.compareAt;
      else if (!p.price) hideOptional(e);
    } else if (/^€\s*29[,.]95$/.test(t)) {
      if (p.price) e.textContent = p.price;
      else if (facts.price) fillFromBlock(e, facts.price);
      else if (facts.offer) e.textContent = facts.offer.price;
      else hideOptional(e);
    } else if (t === "50% KORTING") {
      // The badge and the CTA keep the template's own text (user, 2026-12-20:
      // the competitor's "86% KORTING" / "ORDER NOW – UP TO 70% OFF" were put
      // back by hand to the template's 50%). Only product parameters change them.
      if (p.offerText) e.textContent = p.offerText;
    } else if (/BESTEL NU\s+MET/.test(t)) {
      if (p.ctaText) e.textContent = p.ctaText;
    } else if (/Actie eindigt/.test(t)) {
      if (p.heroSubheadline) e.textContent = p.heroSubheadline;
      else if (facts.caption) fillFromBlock(e, facts.caption);
      else hideOptional(e);
    }
  }
  // Sample stock level ("93% verkocht") is scarcity without a data source.
  // Shown only with an explicit stockPercent parameter in run/product-profile.json.
  for (const stock of [...hero.querySelectorAll(".stock-progress")]) {
    const sold = SOLD[(p.locale || "nl").slice(0, 2).toLowerCase()] || "sold";
    for (const e of [stock, ...stock.parentElement ? [stock.parentElement] : []])
      for (const node of [...e.querySelectorAll("script")]) node.textContent = (node.textContent || "").replace(/% verkocht/g, "% " + sold);
    const label0 = stock.querySelector(".stock-label");
    if (label0) label0.textContent = (label0.textContent || "").replace(/verkocht/, sold);
    if (!p.stockPercent) { hideOptional(stock); continue; }
    const fill = stock.querySelector(".stock-fill") as HTMLElement | null,
      label = stock.querySelector(".stock-label");
    if (fill) fill.style.width = p.stockPercent + "%";
    if (label) label.textContent = (label.textContent || "").replace(/\d+\s?%/, p.stockPercent + "%");
  }
  const image = hero.querySelector(".is-image-wrapper img");
  const sourceHero = source.media.find((m) => m.id === "visualHero")?.url;
  // Explicit profile hero > our generated hero (including its animation) >
  // the competitor's edited hero > the approved master > the untouched source.
  const editedSourceHero = sourceHero && p.assetOverrides?.[normalize(sourceHero)];
  const heroFile = p.heroImage || p.generatedHeroImage || editedSourceHero || p.master;
  if (image && (heroFile || sourceHero)) {
    image.setAttribute("data-product-image", "true");
    image.setAttribute("src", heroFile ? "project:" + heroFile : sourceHero!);
    (image as HTMLElement).style.aspectRatio = "1";
    (image as HTMLElement).style.objectFit = "contain";
    // Slide 1 is our hero; the next slides are the competitor's other hero
    // pictures (their Brand & Media edit when there is one). Without them the
    // sample thumbnails are not product content and stay hidden.
    const gallery = image.closest(".image-slider");
    // Only Brand & Media edits: an unedited competitor picture may show its brand.
    const extra = (facts.gallery || [])
      .map((u) => p.assetOverrides?.[normalize(u)])
      .filter((edited): edited is string => Boolean(edited))
      .map((edited) => "project:" + edited);
    const thumbs = gallery ? [...gallery.querySelectorAll(".is-thumbs-wrapper img")] : [];
    if (gallery && extra.length && thumbs.length >= 2) {
      const slides = [image.getAttribute("src") || "", ...extra];
      thumbs.forEach((thumb, i) => {
        const wrapper = (thumb.closest(".is-thumbnail") || thumb) as HTMLElement;
        if (!slides[i]) {
          wrapper.style.display = "none";
          return;
        }
        thumb.setAttribute("src", slides[i]);
        wrapper.setAttribute("data-img", slides[i]);
        for (const a of ["srcset", "data-src", "data-srcset"]) thumb.removeAttribute(a);
        thumb.removeAttribute("style");
        (thumb as HTMLElement).style.objectFit = "contain";
      });
    } else if (gallery)
      for (const e of [
        ...gallery.querySelectorAll(".is-thumbs-wrapper,.prev,.next"),
      ])
        (e as HTMLElement).style.display = "none";
  }
  const testimonial = [...hero.querySelectorAll("p")].find((e) =>
    /Long Testimonial/i.test(e.textContent || ""),
  );
  const sourceTestimonial = facts.review || source.blocks.find(
    (b) =>
      b.kind === "html" &&
      opensQuote(plain(b.source)) &&
      plain(b.source).length > 70,
  );
  const alreadyShown = sourceTestimonial && hero.ownerDocument.querySelector(
    `[data-component-field="review"][data-funnel-block="${sourceTestimonial.id}"]`,
  );
  if (testimonial && sourceTestimonial && alreadyShown)
    hideOptional(testimonialCard(testimonial, hero)); // no duplicate quote
  else if (testimonial && sourceTestimonial) {
    fillFromBlock(testimonial, sourceTestimonial);
    if(facts.reviewPhoto){
      for(let box:Element|null=testimonial.parentElement;box&&hero.contains(box);box=box.parentElement){
        const avatar=[...box.querySelectorAll('img')].find(i=>{
          const w=parseFloat(i.getAttribute('width')||'0'),h=parseFloat(i.getAttribute('height')||'auto');
          return w>=30&&w<=100&&(!Number.isFinite(h)||h>=30&&h<=100);
        });
        if(!avatar)continue;
        avatar.setAttribute('src',facts.reviewPhoto);
        for(const a of ['data-src','srcset','data-srcset','data-funnel-media'])avatar.removeAttribute(a);
        break;
      }
    }
    // The reviewer's name printed before the comment ("<strong>Charlotte Collins</strong> I've tried…")
    // is not part of the template card: hidden, so the block keeps its structure for the translation.
    const lead = testimonial.querySelector("strong");
    const name = lead && (lead.textContent || "").trim();
    if (lead && name && name.split(/\s+/).length <= 4 && !/[.!?:]/.test(name) && plain(testimonial.textContent || "").startsWith(name))
      ((lead.parentElement && lead.parentElement !== testimonial && (lead.parentElement.textContent || "").trim() === name ? lead.parentElement : lead) as HTMLElement).style.display = "none";
  } else if (testimonial) hideOptional(testimonialCard(testimonial, hero));
}

/** The whole sample comment card (quote, avatar, likes, "3d"), never the hero around it. */
function testimonialCard(testimonial: Element, hero: Element) {
  const text = (e: Element) =>
    [...e.querySelectorAll("style")]
      .reduce((t, s) => t.replace(s.textContent || "", ""), e.textContent || "")
      .replace(/[\s‎]+/g, "");
  const own = text(testimonial).length;
  let card: Element = testimonial;
  for (
    let e = testimonial.parentElement?.closest(".element-wrapper");
    e && e !== hero;
    e = e.parentElement?.closest(".element-wrapper")
  ) {
    if (text(e).length - own > 40 || e.querySelector("a.btn,.btn-container")) break;
    card = e;
  }
  return card;
}

/** The comparison-table component (the user's comparison design) after the
 *  planner bound the competitor's rows: the alternative's column repeats the
 *  rows with crosses, empty rows disappear, and the product name, photo and
 *  theme colour are ours (never the template's sample). */
export function finishComparison(root: Document | Element, p: Pick<CompositionProduct, "productName" | "colour" | "master">) {
  for (const block of [...root.querySelectorAll("[data-comparison-block]")]) {
    let rows = 0;
    for (const mirror of [...block.querySelectorAll("[data-comparison-mirror]")]) {
      const key = mirror.getAttribute("data-comparison-mirror");
      const field = block.querySelector(`[data-component-field="${key}"]`);
      if (!field || field.closest("[data-hidden-template-sample]") || !visibleText(field).trim()) {
        mirror.closest(".vc-feature")?.remove();
        field?.closest(".vc-feature")?.remove();
        continue;
      }
      mirror.innerHTML = field.innerHTML;
      for (const a of [...field.attributes])
        if (a.name.startsWith("data-funnel-")) mirror.setAttribute(a.name, a.value);
      mirror.removeAttribute("data-comparison-mirror");
      rows++;
    }
    for (const style of [...block.querySelectorAll("style")])
      style.textContent = themeComparison(style.textContent || "", p.colour, Math.max(1, rows));
    for (const photo of [...block.querySelectorAll("img[data-comparison-product]")]) {
      if (p.master) photo.setAttribute("src", "project:" + p.master);
      else photo.remove();
      photo.setAttribute("alt", p.productName);
    }
  }
}

/** A press image keeps the width the competitor showed it at: one image can be a
 *  strip of four logos (Ear Cleaner 2026-12-24), which a fixed 140px made illegible. */
export function pressImageStyle(snapshot: Pick<VisualSnapshot, "nodes">, source: Element) {
  const shown = snapshot.nodes.find(node => node.id === source.getAttribute("data-visual-node"))?.rect.width;
  const width = shown && shown > 20 ? Math.round(shown) : 140;
  return `width:${width}px!important;max-width:100%!important;height:auto!important;object-fit:contain`;
}

/** Use the Library's real benefit components, never a hand-written replica. */
function fillFeatureComponents(
  d: Document,
  body: { doc: Document; main: Element },
  snapshot: VisualSnapshot,
  selectors: string[],
  map?: PageMap,
) {
  if (map) {
    const mapped = new MappedView(map, body.main, snapshot);
    const metrics = new Map(snapshot.nodes.map(n => [n.id, n.rect]));
    const bounds = (element: Element) => {
      for (let box: Element | null = element; box; box = box.parentElement) {
        const rect = metrics.get(box.getAttribute("data-visual-node") || "");
        if (rect?.height) return rect;
      }
    };
    const filled: Element[] = [];
    const firstFeature = map.sections.findIndex(s => s.role === 'feature');
    for (const section of firstFeature < 0 ? [] : map.sections.slice(firstFeature)) {
      // Pull only the contiguous feature prefix into the template. Otherwise
      // later features leapfrog guarantees, comparisons and other source blocks.
      if (section.role !== 'feature') break;
      const target = d.querySelector(selectors[filled.length] || "__missing_component__");
      if (!target) break;
      const heading = mapped.copy(section.title);
      const title = [...target.querySelectorAll("p,h2,h3")].find(e => /BASED ON USP/i.test(visibleText(e)));
      const copy = [...target.querySelectorAll("p")].find(e => /Lorem ipsum/i.test(visibleText(e)));
      const sourceTitle = mapped.get(section.title)?.element;
      const titleRect = sourceTitle && bounds(sourceTitle);
      const isLead = (n: number) => {
        const element = mapped.get(n)?.element;
        if (!element || !sourceTitle || element.contains(sourceTitle) || sourceTitle.contains(element)) return false;
        const rect = bounds(element);
        return rect && titleRect ? rect.y + rect.height <= titleRect.y + 2 : n < section.title;
      };
      const leadItems = section.texts.filter(isLead);
      const bodyItems = section.texts.filter(n => n !== section.title && !isLead(n));
      const leads = mapped.copyGroups(leadItems, "p");
      const texts = mapped.copyGroups(bodyItems, "p");
      const image = mapped.get(section.image)?.element;
      if (!heading || !title || !copy || [...leads, ...texts].some(t => !t) || !image?.matches("img,video")) continue;
      // Ratings and short proof lines that appear above the source heading
      // get a separate editable block in the same feature.
      const titleBox = title.closest(".element-wrapper") || title;
      for (const lead of leads as Element[]) {
        lead.setAttribute("data-composed-feature-lead", "");
        lead.setAttribute("data-editorial-type", "text");
        (lead as HTMLElement).style.margin = "0";
        titleBox.before(lead);
      }
      title.replaceWith(heading);
      const paragraph = copy.closest(".paragraph") || copy;
      paragraph.replaceChildren(...texts as Element[]);
      const picture = target.querySelector("img");
      if (picture) {
        if (image.matches("video")) picture.replaceWith(image.cloneNode(true));
        else { picture.setAttribute("src", image.getAttribute("src") || ""); picture.removeAttribute("srcset"); }
      }
      target.setAttribute("data-composition-role", "feature");
      target.setAttribute("data-source-section", section.name);
      const stock = map.texts.filter(text => /reste|restant|voorraad|stock|left/i.test(text))
        .map(text => text.match(/\b(\d+)\s*(?:articles?|stuks?|items?|pieces?)\b/i)?.[1]).find(Boolean);
      for (const label of target.querySelectorAll(".btn-sub-headline,p")) {
        if (!/nog maar\s*\d+\s*stuks/i.test(visibleText(label))) continue;
        if (!stock) hideOptional(label);
        else {
          const walker = d.createTreeWalker(label, 4);
          let node: Node | null;
          while ((node = walker.nextNode()))
            node.nodeValue = (node.nodeValue || "").replace(/\b\d+\b/, stock);
        }
      }
      filled.push(target.closest(".element-wrapper") || target);
      const consumed = new Set(section.items);
      mapped.cut(n => consumed.has(n));
    }
    return filled;
  }
  const metrics = new Map(snapshot.nodes.map((n) => [n.id, n]));
  let featurePrefixEnded = false,
    foundFeature = false;
  const sections = [...body.main.children].filter((section) => {
    if (featurePrefixEnded) return false;
    if (!visibleText(section) && !section.querySelector("img")) return false;
    const balanced = [
      ...section.querySelectorAll(".section_row,.container"),
    ].some((row) => {
      const cols = [...row.children].filter((e) =>
        e.matches(".row-column,.container-box"),
      );
      const widths = cols.map(
        (e) =>
          metrics.get(e.getAttribute("data-visual-node") || "")?.rect.width ||
          0,
      );
      return (
        widths.length === 2 &&
        Math.min(...widths) > 0 &&
        Math.max(...widths) / Math.min(...widths) < 1.5
      );
    });
    const images = [...section.querySelectorAll("img")].some(
      (e) =>
        (metrics.get(e.getAttribute("data-visual-node") || "")?.rect.width ||
          0) > 200,
    );
    if (!balanced || !images) {
      // A trust strip ("As seen in…") before the first feature is skipped;
      // after the features have started, the first other section ends them.
      if (foundFeature) featurePrefixEnded = true;
      return false;
    }
    foundFeature = true;
    return true;
  });
  const filled: Element[] = [];
  for (const [index, section] of sections.entries()) {
    const target = d.querySelector(selectors[index] || "__missing_component__");
    if (!target) break;
    const heading = [...section.querySelectorAll("h1,h2,h3,p")].find(
      (e) =>
        parseFloat(
          metrics.get(e.getAttribute("data-visual-node") || "")?.style[
            "font-size"
          ] || "0",
        ) >= 20 && visibleText(e).length > 20,
    );
    // One non-feature section before the benefits must not prevent later
    // competitor sections from being mapped.
    if (!heading) continue;
    const title = [...target.querySelectorAll("p,h2,h3")].find((e) =>
      /BASED ON USP/i.test(visibleText(e)),
    );
    const copy = [...target.querySelectorAll("p")].find((e) =>
      /Lorem ipsum/i.test(visibleText(e)),
    );
    const image = [...section.querySelectorAll("img")].sort(
      (a, b) =>
        (metrics.get(b.getAttribute("data-visual-node") || "")?.rect.width ||
          0) -
        (metrics.get(a.getAttribute("data-visual-node") || "")?.rect.width ||
          0),
    )[0];
    const originalCopy = [...section.querySelectorAll(".paragraph")].find(
      (e) =>
        !e.contains(heading) &&
        e.querySelector("p") &&
        visibleText(e).length > 80,
    );
    if (!title || !copy || !image || !originalCopy) continue;
    const largeImages = [...section.querySelectorAll("img")].filter((e) => {
      const r = metrics.get(e.getAttribute("data-visual-node") || "")?.rect;
      return r && r.width > 200 && r.height > 150;
    });
    if (largeImages.length > 1) continue;
    // Unknown editorial children must not be discarded by mapping only the
    // first paragraph into a card. Fall back to the intact source section.
    // Funnelish buttons are <a class=btn> or <div class=btn data-goto-element>.
    const buttons = [...section.querySelectorAll(".btn,.btn-v2")],
      lastButton = buttons
        .map((e) => metrics.get(e.getAttribute("data-visual-node") || "")?.rect)
        .filter(Boolean)
        .sort((a, b) => b!.y - a!.y)[0];
    const extra = [
      ...section.querySelectorAll("[data-funnel-block],[data-funnel-text]"),
    ].filter(
      (e) =>
        !heading.contains(e) &&
        e !== heading &&
        !originalCopy.contains(e) &&
        !e.closest(".btn,.btn-v2"),
    );
    // A short label above the title ("Rated 4.8/5 by customers") has no slot in
    // the template feature: it is dropped, never a reason to skip the feature.
    const headingTop = metrics.get(heading.getAttribute("data-visual-node") || "")?.rect.y;
    const isEyebrow = (e: Element) => {
      const n = metrics.get(e.getAttribute("data-visual-node") || "");
      return Boolean(n && headingTop !== undefined && n.rect.y + n.rect.height <= headingTop + 2 && visibleText(e).length < 60);
    };
    for (let i = extra.length - 1; i >= 0; i--) if (isEyebrow(extra[i])) extra.splice(i, 1);
    if (
      extra.some((e) => {
        const n = metrics.get(e.getAttribute("data-visual-node") || "");
        return !(
          n &&
          lastButton &&
          n.rect.y >= lastButton.y &&
          visibleText(e).length < 120 &&
          parseFloat(n.style["font-size"]) <= 16
        );
      })
    )
      continue;
    title.innerHTML = heading.innerHTML;
    const block = heading.getAttribute("data-funnel-block");
    if (block) title.setAttribute("data-funnel-block", block);
    // Keep the template paragraph's typography, source paragraph grouping/emphasis.
    const paragraph = copy.closest(".paragraph") || copy.parentElement!;
    paragraph.innerHTML = originalCopy.innerHTML;
    (paragraph as HTMLElement).style.textAlign =
      metrics.get(originalCopy.getAttribute("data-visual-node") || "")?.style[
        "text-align"
      ] || "left";
    const picture = target.querySelector("img");
    if (picture) {
      picture.setAttribute("src", image.getAttribute("src") || "");
      picture.setAttribute("alt", image.getAttribute("alt") || "");
    }
    // The template's button text stays as it is (user, 2026-12-20: "os botões
    // não é para se alterar"). Only the caption under it comes from the source;
    // template sample urgency ("eindigt vanavond 23:59") with no source
    // equivalent is removed.
    const transplant = (to: Element, from: Element) => {
      to.innerHTML = from.innerHTML;
      for (const a of [...from.attributes])
        if (a.name.startsWith("data-funnel-")) to.setAttribute(a.name, a.value);
    };
    const templateButton = target.querySelector("a.btn,a.btn-v2");
    if (templateButton) {
      const captionWrapper = templateButton.closest(".element-wrapper")?.nextElementSibling;
      if (captionWrapper?.matches(".element-wrapper") && !captionWrapper.querySelector("img,a,button")) {
        const paragraph = captionWrapper.querySelector("p"),
          sourceCaption = extra.find((e) => !e.closest(".btn,.btn-v2"));
        if (paragraph && sourceCaption) transplant(paragraph, sourceCaption);
        else hideOptional(captionWrapper);
      }
    }
    target.setAttribute(
      "data-source-section",
      section.getAttribute("data-visual-node") || "",
    );
    target.setAttribute("data-composition-role", "feature");
    filled.push(target.closest(".element-wrapper") || target);
    section.remove();
  }
  return filled;
}

/** A step number or a figure on its own ("01", "91%", "4.8/5"). */
export const isFigure = (text: string) => /^[\s\d.,:%+×x/#-]{1,8}$/i.test(text.trim()) && /\d/.test(text);
/** Black/grey body text colour (low saturation, dark); anything else is a design colour. */
export function isNeutralDark(colour: string | undefined) {
  const m = String(colour || "").match(/rgba?\(([^)]+)\)/);
  const hex = String(colour || "").match(/^#([0-9a-f]{6})/i);
  const [r, g, b] = m ? m[1].split(/[ ,/]+/).map(Number) : hex ? [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) : [NaN, NaN, NaN];
  if (![r, g, b].every(Number.isFinite)) return true;
  return Math.max(r, g, b) - Math.min(r, g, b) <= 40 && 0.299 * r + 0.587 * g + 0.114 * b <= 120;
}
function applyEditorialDesign(
  body: { doc: Document; main: Element },
  bundle: VisualBundle,
  blocks: TextBlock[],
  components: Record<string, any>,
  view: string,
) {
  const type = components.editorialTypography;
  if (!type) return;
  const metrics = new Map(bundle.snapshot.nodes.map((n) => [n.id, n]));
  const element = (b: TextBlock) =>
    body.main.querySelector(`[data-funnel-block="${b.id}"]`);
  const format = (e: Element, size: number, line: number, gutter = false, recolour = true) => {
    const p = e.closest(".paragraph") || e;
    p.setAttribute('data-font-origin','template');
    e.setAttribute('data-editorial-type',size>=24?'headline':'text');
    (p as HTMLElement).style.fontFamily = type.fontFamily;
    (p as HTMLElement).style.fontSize = size + "px";
    (p as HTMLElement).style.lineHeight = String(line);
    (e as HTMLElement).style.fontFamily = type.fontFamily;
    (e as HTMLElement).style.fontSize = size + "px";
    (e as HTMLElement).style.lineHeight = String(line);
    if (type.color && recolour) (e as HTMLElement).style.color = type.color;
    for (const paragraph of [...p.querySelectorAll("p")])
      (paragraph as HTMLElement).style.margin = "0";
    if (type.color && recolour) (p as HTMLElement).style.color = type.color;
    // Only Funnelish's own .paragraph wrapper loses its side padding; a competitor element
    // keeps its own (Lungs Pills, 2026-12-18: the checkbox indent and the padding of the
    // highlighted boxes were zeroed, so text sat on the box edge).
    if (gutter && p !== e && p.parentElement) {
      (p as HTMLElement).style.paddingLeft = "0";
      (p as HTMLElement).style.paddingRight = "0";
    }
  };
  for (const b of blocks) {
    const e = element(b);
    // Button labels keep the competitor's own colour/size: editorial dark text
    // on a brand-coloured button made the CTA unreadable.
    if (!e || e.closest("a.btn,a.btn-v2,button,.btn-container")) continue;
    const n = metrics.get(e.getAttribute("data-visual-node") || "");
    if (!n) continue;
    const size = parseFloat(n.style["font-size"]);
    // Comment actions are compact interface labels, including their translated
    // form. Their source columns were sized for UI text, not editorial copy.
    if (/^(?:j['’]aime|r[eé]pondre|like|reply|vind ik leuk|beantwoorden)$/i.test(visibleText(e).trim())) {
      for (const actionLabel of body.main.querySelectorAll(`[data-funnel-block="${b.id}"]`)) {
        actionLabel.removeAttribute("data-editorial-type");
        (actionLabel as HTMLElement).style.setProperty("font-size", Math.min(size || 14, 14) + "px", "important");
        (actionLabel as HTMLElement).style.whiteSpace = "nowrap";
        let actions = actionLabel.parentElement;
        while (actions && visibleText(actions).length < 160) {
          if (actions.children.length > 1 && /j['’]aime|like|vind ik leuk/i.test(visibleText(actions)) &&
              /r[eé]pondre|reply|beantwoorden/i.test(visibleText(actions))) {
            actions.setAttribute("data-comment-actions", "");
            actions.setAttribute("style", (actions.getAttribute("style") || "") + ";display:flex!important;flex-wrap:wrap!important;gap:8px;align-items:center");
            for (const child of [...actions.children])
              child.setAttribute("style", (child.getAttribute("style") || "") + ";flex:0 0 auto!important;width:auto!important;min-width:0!important");
            for (const wrapper of [...actions.querySelectorAll("div")])
              wrapper.setAttribute("style", (wrapper.getAttribute("style") || "") + ";display:contents!important");
            for (const icon of [...actions.querySelectorAll("img")])
              icon.setAttribute("style", (icon.getAttribute("style") || "") + ";width:14px!important;height:14px!important;max-width:14px!important;margin:0!important");
            for (const label of [...actions.querySelectorAll("p")]) {
              label.removeAttribute("data-editorial-type");
              label.setAttribute("style", (label.getAttribute("style") || "") + ";font-size:12px!important;white-space:nowrap;margin:0!important");
            }
            break;
          }
          actions = actions.parentElement;
        }
      }
      continue;
    }
    // Step numbers and figures ("01", "91%") are the competitor's design, not copy.
    if (isFigure(visibleText(e))) continue;
    // Only neutral dark text takes the template colour; the competitor's accent colours
    // and light text on dark cards stay (Lungs Pills, 2026-12-18: white "91%" on navy
    // became dark grey and disappeared).
    const recolour = isNeutralDark(n.style["color"]);
    if (b.role === "headline") {

      format(e, type.headingSize, type.headingLineHeight, true, recolour);
      (e as HTMLElement).style.fontWeight = "700";
      const group = e.closest(".paragraph");
      if (group && group.querySelectorAll("p").length > 1) {
        const first = [...group.querySelectorAll("p")].find((p) =>
          visibleText(p),
        );
        if (first === e) {
          (group as HTMLElement).style.marginTop = "10px";
          (group as HTMLElement).style.paddingTop = "5px";
          const gap = e.nextElementSibling;
          if (gap?.tagName === "P" && !visibleText(gap))
            (gap as HTMLElement).style.lineHeight = "25px";
        }
      }
    } else if (size >= 18 && size <= 20)
      format(e, type.paragraphSize, type.paragraphLineHeight, true, recolour);
  }
  const headline = blocks.find(
      (b) => b.kind === "html" && b.role === "headline",
    ),
    title = headline && element(headline);
  if (title) {
    format(
      title,
      view === "mobile" ? type.headlineMobile : type.headlineDesktop,
      type.headlineLineHeight,
      true,
    );
    if (type.headlineColor)
      (title as HTMLElement).style.color = type.headlineColor;
    const p = title.closest(".paragraph") || title;
    if (p.parentElement) {
      (p as HTMLElement).style.padding = "0 0 5px";
      (p as HTMLElement).style.marginTop = "5px";
    }
    const next = blocks[blocks.indexOf(headline!) + 1],
      subtitle = next && element(next);
    if (subtitle) {
      format(subtitle, type.subtitleSize, type.subtitleLineHeight);
      (subtitle.closest(".paragraph") as HTMLElement | null)?.style.setProperty("padding", "10px");
      if (type.subtitleWeight) {
        const rule = body.doc.createElement("style");
        const marker = subtitle.getAttribute("data-visual-node");
        rule.textContent = `[data-visual-node="${marker}"] strong,[data-visual-node="${marker}"] b{font-weight:${Number(type.subtitleWeight)}!important}`;
        body.doc.head.append(rule);
        (subtitle as HTMLElement).style.fontWeight = String(
          type.subtitleWeight,
        );
        for (const emphasis of [...subtitle.querySelectorAll("strong,b")])
          (emphasis as HTMLElement).style.fontWeight = String(
            type.subtitleWeight,
          );
      }
    }
  }
  for (const image of [...body.main.querySelectorAll("img")])
    if (
      (metrics.get(image.getAttribute("data-visual-node") || "")?.rect.width ||
        0) >= 200
    )
      {
        (image as HTMLElement).style.borderRadius = type.imageRadius + "px";
        (image as HTMLElement).style.maxWidth = '100%';
        (image as HTMLElement).style.width = '100%';
        (image as HTMLElement).style.height = 'auto';
        // A linked picture's intrinsic width otherwise forces its centred
        // anchor beyond the article column even when the image is responsive.
        for (let parent = image.parentElement; parent?.matches('picture,a'); parent = parent.parentElement) {
          (parent as HTMLElement).style.display = 'block';
          (parent as HTMLElement).style.width = '100%';
          (parent as HTMLElement).style.maxWidth = '100%';
        }
      }
  const byline = blocks.find((b) =>
      /^(Av |By |Door |Von |Par |Por )/i.test(plain(b.source)),
    ),
    label = byline && element(byline),
    markup = components.authorMarkup?.[view];
  if (label && markup) {
    let container = label.closest(".container-wrapper");
    while (container && !container.querySelector("img"))
      container =
        container.parentElement?.closest(".container-wrapper") || null;
    const old = container?.closest(".element-wrapper");
    if (old) {
      const image = old.querySelector("img"),
        holder = body.doc.createElement("div");
      holder.innerHTML = markup;
      const replacement = holder.firstElementChild!;
      const field = replacement.querySelector(
          '[data-component-field="author"]',
        )!,
        portrait = replacement.querySelector("img")!;
      field.innerHTML = label.innerHTML;
      field.setAttribute("data-funnel-block", byline!.id);
      if (image) portrait.setAttribute("src", image.getAttribute("src") || "");
      portrait.setAttribute("alt", "");
      const section = old.closest("section");
      const padding = section
        ? metrics.get(section.getAttribute("data-visual-node") || "")?.style
            .padding || "0"
        : "0";
      const values = padding.split(/\s+/).map(parseFloat),
        gutter = values.length > 1 ? values[1] : values[0];
      (replacement as HTMLElement).style.marginLeft = -(gutter || 0) + "px";
      (replacement as HTMLElement).style.marginRight = -(gutter || 0) + "px";
      (replacement as HTMLElement).style.width =
        `calc(100% + ${(gutter || 0) * 2}px)`;
      old.replaceWith(replacement);
    }
  }
}

function fillShellFields(
  d: Document,
  components: Record<string, any>,
  p: CompositionProduct,
  template: VisualBundle,
  page: FinalPage,
  view: string,
  sourceSidebarUsps: TextBlock[][] = [],
) {
  for (const frame of components.navbarImageFrames || [])
    for (const image of [...d.querySelectorAll(frame.selector)]) {
      (image as HTMLElement).style.aspectRatio = String(frame.aspectRatio);
      (image as HTMLElement).style.objectFit = "contain";
    }
  if (/^#[a-f0-9]{3,8}$/i.test(p.colour))
    for (const selector of components.brandAccents || [])
      for (const element of [...d.querySelectorAll(selector)])
        (element as HTMLElement).style.background = p.colour;
  for (const binding of components.themeBindings || []) {
    const value = p.theme?.[binding.token];
    if (!value || !/^#[a-f0-9]{3,8}$/i.test(value)) continue;
    for (const e of [...d.querySelectorAll(binding.selector)])
      (e as HTMLElement).style.setProperty(binding.property, value);
  }
  if (page === "advertorial" && components.sidebar) {
    const sidebar = d.querySelector(components.sidebar);
    if (sidebar) {
      hideUnprovenSidebarRecommendation(sidebar);
      const usps = [...sidebar.querySelectorAll("p")].filter((e) =>
        /^USP\d?$/i.test(visibleText(e)),
      );
      usps.forEach((e, i) => {
        if ((p.sidebarUsps || p.heroUsps)?.[i])
          e.textContent = (p.sidebarUsps || p.heroUsps)![i];
        // Otherwise the competitor's own sidebar benefits (translated later).
        else if (sourceSidebarUsps[i]) fillUspLine(e, sourceSidebarUsps[i]);
        else {
          const row = e.closest(".container-wrapper") || e.closest(".element-wrapper");
          hideOptional(row && row.querySelectorAll("p").length === 1 ? row : e);
        }
      });
      const images = [...sidebar.querySelectorAll("img")];
      const metrics = new Map(template.snapshot.nodes.map((n) => [n.id, n]));
      images.sort((a, b) => {
        const area = (e: Element) => {
          const r = metrics.get(e.getAttribute("data-visual-node") || "")?.rect;
          return r ? r.width * r.height : 0;
        };
        return area(b) - area(a);
      });
      if (images[0] && p.master)
        images[0].setAttribute("src", "project:" + p.master);
    }
  }
  if (page === "content" && p.logo)
    for (const selector of components.navbar || []) {
      const node = d.querySelector(selector);
      const images = [...(node?.querySelectorAll("img") || [])];
      if (images.length === 1) {
        images[0].setAttribute("src", "project:" + p.logo);
        const frame = components.logoFrame?.[view] || components.logoFrame;
        if (frame) {
          const style = (images[0] as HTMLElement).style;
          style.width = frame.width + "px";
          style.height = frame.height + "px";
          style.objectFit = "contain";
          style.marginTop = frame.marginTop + "px";
          style.marginBottom = frame.marginBottom + "px";
        }
      }
    }
}

/** Checkout, upsell and thank-you pages keep the template's layout, but its logo
 *  placeholder ("LOGO" circle) becomes our logo and its main button takes the funnel
 *  colour (Zenvia, 2026-12-18: only the advertorial and Sales Page were branded).
 *  The "no, thanks" buttons stay neutral. */
export function brandFixedPage(d: Document, components: Record<string, any>, p: Pick<CompositionProduct, "logo" | "colour">) {
  // Template sample blocks with no product data (checkout testimonials "Peter van Dijk"
  // with an empty quote) are removed, as the user did by hand (Enery Saver, 2026-12-20).
  for (const selector of components.removeSamples || [])
    for (const e of [...d.querySelectorAll(selector)]) (e.closest(".element-wrapper") || e).remove();
  if (p.logo)
    for (const selector of components.logos || [])
      for (const image of [...d.querySelectorAll(selector)]) {
        image.setAttribute("src", "project:" + p.logo);
        for (const a of ["srcset", "data-src", "data-srcset"]) image.removeAttribute(a);
        (image as HTMLElement).style.objectFit = "contain";
      }
  if (/^#[a-f0-9]{3,8}$/i.test(p.colour))
    for (const selector of components.brandAccents || [])
      for (const element of [...d.querySelectorAll(selector)])
        (element as HTMLElement).style.background = p.colour;
}

/** Template sample copy that must never reach a reviewed page unnoticed. Detection
 * only: values are not invented here; missing data is reported for review. */
const templatePlaceholders: [RegExp, string][] = [
  [/Product[_ ]?Name|\bProduct™/i, "nome do produto do template"],
  [/STORE[_ ]?NAME|@STORE\.com\b/i, "nome da loja do template (falta storeName no perfil)"],
  [/\bUSP\s?\d?\b|BASED ON USP/i, "USP de exemplo"],
  [/Lorem ipsum/i, "texto Lorem ipsum"],
  [/Function\/Promise|Pain-point solution|DESCRIBE_/i, "headline de exemplo"],
  [/Long Testimonial/i, "testemunho de exemplo"],
  [/\bLOCATION\b/, "morada de exemplo"],
  [/\$\s?0\b/, "valor em dólares do template"],
];
function templateLeftovers(d: Document, storeEmail?: string) {
  const found = new Map<string, Set<string>>();
  const walker = d.createTreeWalker(d.body, 4);
  let n: Node | null;
  while ((n = walker.nextNode())) {
    if (n.parentElement?.closest("style,script,[data-visual-layout=mobile],[data-hidden-template-sample]")) continue;
    const text = (n.nodeValue || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    for (const [pattern, label] of templatePlaceholders)
      if (pattern.test(text)) {
        if (!found.has(label)) found.set(label, new Set());
        found.get(label)!.add(text.slice(0, 80));
      }
    // Copy taken from the competitor must not keep the competitor's contact
    // address: customers would write to another shop.
    const email = text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
    if (email && !storeEmail && n.parentElement?.closest("[data-funnel-block],[data-funnel-text]")) {
      const label = "email de contacto do concorrente no texto copiado";
      if (!found.has(label)) found.set(label, new Set());
      found.get(label)!.add(email[0]);
    }
  }
  return [...found].map(([label, samples]) => ({ label, samples: [...samples].slice(0, 5) }));
}

/** Restore editorial disclosure without copying the competitor's JavaScript. */
function nativeDisclosures(d: Document) {
  for (const header of [...d.querySelectorAll(".faq-header")]) {
    const item = header.parentElement,
      answer = header.nextElementSibling;
    if (!item || !answer || item.tagName === "DETAILS") continue;
    const details = d.createElement("details"),
      summary = d.createElement("summary");
    for (const a of [...item.attributes]) details.setAttribute(a.name, a.value);
    for (const a of [...header.attributes])
      summary.setAttribute(a.name, a.value);
    details.setAttribute("data-local-disclosure", "true");
    summary.innerHTML = header.innerHTML;
    header.replaceWith(summary);
    details.append(...[...item.childNodes]);
    item.replaceWith(details);
  }
  const css = d.createElement("style");
  css.setAttribute("data-composition-source-style", "true");
  css.textContent =
    "details[data-local-disclosure]>summary{list-style:none}details[data-local-disclosure]>summary::-webkit-details-marker{display:none}details[data-local-disclosure][open]>.faq-content-wrapper{grid-template-rows:1fr!important;max-height:none!important;height:auto!important}details[data-local-disclosure][open] .faq-icon{transform:rotate(180deg)}";
  d.head.append(css);
}

/** Geometry and evidence pointers are enough for editorial choices; raw HTML/CSS
 * remain server-side. This context does not trigger a model call. */
export function compactVisualContext(
  bundle: VisualBundle,
  archive: string,
  view: string,
) {
  const d = parseHTML(bundle.html).document,
    byId = new Map(bundle.snapshot.nodes.map((n) => [n.id, n]));
  const sections = [
    ...d.querySelectorAll("main>section,main>article,.main-wrapper>section"),
  ].filter(
    (e) =>
      (byId.get(e.getAttribute("data-visual-node") || "")?.rect.height || 0) >
      0,
  );
  const properties = [
    "display",
    "font-family",
    "font-size",
    "font-weight",
    "line-height",
    "text-align",
    "color",
    "background-color",
    "margin",
    "padding",
    "gap",
  ];
  return {
    screenshot: path.join(archive, view, "original.png"),
    sectionCrops: path.join(archive, view, "sections/index.json"),
    snapshot: path.join(archive, view, "snapshot.json"),
    states: bundle.states || [],
    viewportWidth: bundle.snapshot.width,
    pageHeight: bundle.snapshot.height,
    sections: sections.map((e) => {
      const n = byId.get(e.getAttribute("data-visual-node") || "")!;
      const members = new Set(
        [e, ...e.querySelectorAll("*")].map((e) =>
          e.getAttribute("data-visual-node"),
        ),
      );
      return {
        node: n.id,
        geometry: n.rect,
        text: visibleText(e).slice(0, 500),
        styles: Object.fromEntries(
          properties.filter((k) => n.style[k]).map((k) => [k, n.style[k]]),
        ),
        headings: bundle.snapshot.nodes
          .filter(
            (n) =>
              members.has(n.id) &&
              ["H1", "H2", "H3", "P"].includes(n.tag) &&
              parseFloat(n.style["font-size"]) >= 20 &&
              n.rect.width > 0,
          )
          .map((n) => ({
            node: n.id,
            text: n.text.slice(0, 180),
            geometry: n.rect,
            fontSize: n.style["font-size"],
            lineHeight: n.style["line-height"],
          })),
        media: bundle.snapshot.occurrences
          .filter((o) => members.has(o.node) && o.kind === "image")
          .map((o) => ({
            node: o.node,
            url: o.url,
            geometry: o.rect,
            missing: o.missing || false,
          })),
      };
    }),
  };
}

/** Where the competitor has a video we show its GIF (converted with quality
 *  profiles at download, tools/videos.ts; the Brand & Media edit wins), in the
 *  video's own frame. A video without a GIF keeps its poster. */
export function videosToGifs(
  main: Element,
  snapshot: Pick<VisualSnapshot, "occurrences" | "nodes">,
  p: Pick<CompositionProduct, "assetOverrides" | "videoGifs">,
) {
  for (const video of [...main.querySelectorAll("video")]) {
    const node = video.getAttribute("data-visual-node");
    const occurrence = snapshot.occurrences.find(
      (o) => o.node === node && o.kind === "video",
    );
    if (!occurrence?.url) continue;
    const key = normalize(occurrence.url);
    const gif =
      p.assetOverrides?.[key] ||
      p.assetOverrides?.[key.split("#")[0]] ||
      p.videoGifs?.[key.split("#")[0]];
    if (!gif) continue;
    const metrics = snapshot.nodes.find((n) => n.id === node);
    const image = main.ownerDocument.createElement("img");
    for (const a of [...video.attributes])
      if (["class", "style", "data-visual-node", "id"].includes(a.name) || a.name.startsWith("data-funnel-"))
        image.setAttribute(a.name, a.value);
    image.setAttribute("src", "project:" + gif);
    image.setAttribute("alt", video.getAttribute("aria-label") || "");
    const s = metrics?.style || {};
    const frame = [
      "display:block",
      "width:100%",
      "height:auto",
      `object-fit:${s["object-fit"] && s["object-fit"] !== "fill" ? s["object-fit"] : "cover"}`,
      s["border-radius"] && s["border-radius"] !== "0px" ? `border-radius:${s["border-radius"]}` : "",
      metrics?.rect?.width && metrics.rect.height ? `aspect-ratio:${Math.round(metrics.rect.width)} / ${Math.round(metrics.rect.height)}` : "",
      metrics?.rect?.width ? `max-width:${Math.round(metrics.rect.width)}px` : "",
    ].filter(Boolean).join(";");
    image.setAttribute("style", (image.getAttribute("style") || "") + ";" + frame);
    image.setAttribute("data-competitor-video", occurrence.url);
    video.replaceWith(image);
  }
}
/** projects/<produto>-<locale> → "nl-NL". */
const projectLocale = (project: string) => {
  const m = project.replace(/[\\/]+$/, "").match(/-([a-z]{2})-([a-z]{2})$/i);
  return m ? m[1].toLowerCase() + "-" + m[2].toUpperCase() : "";
};
export async function composeVisualPages(
  sources: CapturedPage[],
  scope: number[],
  templates: TemplateSet,
  p: CompositionProduct,
  id: string,
  project: string,
  options: VisualCompositionOptions = {},
): Promise<ComposedPage[]> {
  const stage = options.stage || "final";
  let pageMaps: PageMapFile | null = null;
  try { pageMaps = JSON.parse(await readFile(path.join(project, "funil/page-map.json"), "utf8")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const pages: ComposedPage[] = [];
  const contact = templateContact(templates.html.content || "");
  p = { ...p, storeEmail: p.storeEmail || contact.email, storeAddress: p.storeAddress || contact.address };
  const pageOrder: FinalPage[] = [
    "advertorial",
    "content",
    "checkout",
    "upsell-thank-you",
    "upsell-purchase",
    "thank-you",
  ];
  // The Sales Page hero's USPs, per competitor/view: the advertorial's product
  // box reuses them when the competitor's advertorial has no benefits of its own.
  const salesHeroUsps = new Map<string, TextBlock[][]>();
  for (const competitor of scope)
    // Sales Page first, so its hero is known when the advertorial is composed.
    for (const page of [
      "content",
      ...pageOrder.filter((x) => x !== "content"),
    ] as FinalPage[]) {
      const source = sources.find(
        (s) => s.competitor === competitor && s.page === page,
      )?.capture;
      const visual = templates.visual?.[page];
      if (!visual) throw Error("Template visual não validado: " + page);
      const captures: Record<string, string> = {},
        context: Record<string, unknown> = {},
        blocks: TextBlock[] = [],
        assets: Record<string, string> = {},
        media: PageCapture["media"] = [];
      const libraryMemory: LibraryMemory = {};
      for (const view of ["desktop", "mobile"]) {
        const template = await materializeVisualArchive(
          visual.archive,
          view,
          project,
          id,
        );
        Object.assign(assets, template.assets);
        const d = parseHTML(template.html).document;
        const libraryStyles = new Map<string, string[]>(),
          libraryPrefix = page + "-" + view + "-library",
          templateBaseStyles = [...d.head.querySelectorAll("style")]
            .map((e) => e.textContent || "")
            .join("\n");
        const fixed = !["advertorial", "content"].includes(page);
        if (stage !== "template" && !fixed && source?.visualArchive) {
          const original = await materializeVisualArchive(
            source.visualArchive,
            view,
            project,
            id,
          );
          Object.assign(assets, original.assets);
          context[view] = compactVisualContext(
            original,
            source.visualArchive,
            view,
          );
          const metadataDoc = parseHTML(original.html).document;
          const discovered = annotateEditorial(metadataDoc.body, source, view);
          const byId = new Map(original.snapshot.nodes.map((n) => [n.id, n]));
          const pageWidth = original.snapshot.width || 0;
          // Shown on the page: a box inside the page width, not hidden. A
          // closed cart drawer keeps its full size, only hidden and off-screen.
          const shown = (e: Element) => {
            const n = byId.get(e.getAttribute("data-visual-node") || "");
            return Boolean(
              n &&
                n.rect.width > 0 &&
                n.rect.height > 0 &&
                n.style.visibility !== "hidden" &&
                n.style.display !== "none" &&
                (!pageWidth || (n.rect.x < pageWidth && n.rect.x + n.rect.width > 0)),
            );
          };
          // Store chrome is never the product's hero: we use our own navbar,
          // cart, countdown and footer.
          const chrome = (e: Element) =>
            Boolean(
              e.closest(
                'header,nav,footer,dialog,[role=dialog],[aria-modal=true],cart-drawer,cart-notification,[id*="cart" i],[class*="drawer" i],[class*="announcement" i]',
              ),
            );
          const headlineElements = new Map<string, Element>();
          for (const block of discovered) {
            // The same text can sit in several elements (a visible <h1> and a
            // hidden duplicate): judge each one, not only the first in the DOM.
            const elements = [
              ...metadataDoc.querySelectorAll(
                block.textNode !== undefined
                  ? `[data-funnel-text~="${block.id}"]`
                  : `[data-funnel-block="${block.id}"]`,
              ),
            ];
            if (!elements.length) continue;
            const heading = elements.find((e) => {
              const n = byId.get(e.getAttribute("data-visual-node") || "");
              const childHeading = [...e.querySelectorAll("strong,b,span")].some(
                (child) =>
                  visibleText(child) === visibleText(e) &&
                  parseFloat(
                    byId.get(child.getAttribute("data-visual-node") || "")?.style[
                      "font-size"
                    ] || "0",
                  ) >= 24,
              );
              return Boolean(
                n && (parseFloat(n.style["font-size"]) >= 24 || childHeading) && shown(e),
              );
            });
            if (heading && !chrome(heading)) {
              block.role = "headline";
              headlineElements.set(block.id, heading);
            } else if (/^[✔✓☑✅]/.test(plain(block.source))) block.role = "usp";
          }
          // The hero sits under the page's main title: its visible <h1>, else
          // the visible heading highest on the page.
          const top = (e: Element) =>
            byId.get(e.getAttribute("data-visual-node") || "")?.rect.y ?? Infinity;
          // In the first screen the LARGEST heading wins over the first one: a
          // promo bar ("Limited Time Offer – Act Fast!", 25px) sits above the
          // 32px product title (Enery Saver, 2026-12-20).
          const size = (e: Element) =>
            Math.max(
              ...[e, ...e.querySelectorAll("strong,b,span")].map((x) =>
                parseFloat(byId.get(x.getAttribute("data-visual-node") || "")?.style["font-size"] || "0") || 0,
              ),
            );
          const firstTop = Math.min(...[...headlineElements.values()].map(top));
          const heroHeadings = [...headlineElements.entries()].sort(
            ([, a], [, b]) =>
              Number(b.tagName === "H1") - Number(a.tagName === "H1") ||
              Number(top(b) < firstTop + 900) - Number(top(a) < firstTop + 900) ||
              (top(a) < firstTop + 900 ? size(b) - size(a) : 0) ||
              top(a) - top(b),
          );
          if (heroHeadings.length) {
            // fillHero and the typography read "the first headline": make it this one.
            const chosen = discovered.findIndex((b) => b.id === heroHeadings[0][0]),
              first = discovered.findIndex((b) => b.role === "headline");
            if (chosen > first) discovered.splice(first, 0, ...discovered.splice(chosen, 1));
          }
          const semanticMap = pageMaps?.pages[`${competitor}/${page}`];
          const mappedMetadata = semanticMap ? new MappedView(semanticMap, metadataDoc.body, original.snapshot) : null;
          if (mappedMetadata && semanticMap) {
            const titleId = mappedMetadata.block(semanticMap.title);
            for (const b of discovered) b.role = semanticMap.headings.some(n => mappedMetadata.block(n) === b.id) || b.id === titleId ? "headline" : undefined;
            const chosen = discovered.findIndex(b => b.id === titleId);
            if (chosen >= 0) discovered.unshift(...discovered.splice(chosen, 1));
          }
          const firstHeading = mappedMetadata && semanticMap
              ? discovered.find(b => b.id === mappedMetadata.block(semanticMap.title))
              : heroHeadings.length
              ? discovered.find((b) => b.id === heroHeadings[0][0])
              : discovered.find((b) => b.role === "headline"),
            headingElement =
              (firstHeading && headlineElements.get(firstHeading.id)) ||
              (firstHeading &&
                metadataDoc.querySelector(
                  `[data-funnel-block="${firstHeading.id}"]`,
                )),
            heroRegion =
              headingElement?.closest("section") ||
              metadataDoc.querySelector("main") ||
              metadataDoc.body;
          const heroImage = [...heroRegion.querySelectorAll("img")]
            .filter(
              (e) =>
                (byId.get(e.getAttribute("data-visual-node") || "")?.rect
                  .width || 0) >= 200,
            )
            .sort((a, b) => {
              const area = (e: Element) => {
                const r = byId.get(
                  e.getAttribute("data-visual-node") || "",
                )?.rect;
                return r ? r.width * r.height : 0;
              };
              return area(b) - area(a);
            })[0];
          const heroFacts: SourceHero =
            page === "content" ? sourceHeroFacts(heroRegion, discovered) : { usps: [] };
          if (mappedMetadata && semanticMap && page === "content") {
            const block = (n: number) => discovered.find(b => b.id === mappedMetadata.block(n));
            heroFacts.uspGroups = semanticMap.hero.usps.map(ns => ns.map(block).filter((b): b is TextBlock => Boolean(b)));
            heroFacts.usps = heroFacts.uspGroups.flat();
            heroFacts.review = semanticMap.hero.review.map(block).find(Boolean);
            const photo=semanticMap.sections.find(s=>s.role==='hero')?.items.filter(n=>semanticMap.kinds[n-1]==='image'&&n<(semanticMap.hero.review[0]||0)).at(-1);
            heroFacts.reviewPhoto=photo ? mappedMetadata.get(photo)?.element.getAttribute('src')||undefined : undefined;
            heroFacts.price = block(semanticMap.hero.price);
            heroFacts.cta = block(semanticMap.hero.cta);
            heroFacts.caption = block(semanticMap.hero.caption);
            heroFacts.promise = undefined;
          }
          // The competitor's hero gallery (after its first picture, which our hero
          // replaces) fills the template slider's other slides, as the user did by
          // hand on Enery Saver (2026-12-20): generated hero GIF + 2 competitor images.
          if (page === "content") {
            const realUrl = (img: Element) => {
              const node = img.getAttribute("data-visual-node");
              const found = original.snapshot.occurrences.filter((o) => o.node === node && ["image", "lazy"].includes(o.kind)).map((o) => o.url);
              return [...found, img.getAttribute("data-src") || "", img.getAttribute("src") || ""].find((u) => u && !u.startsWith("data:")) || "";
            };
            const gallery = [...heroRegion.querySelectorAll(".image-slider img, [class*='gallery' i] img, [class*='carousel' i] img")].map(realUrl).filter(Boolean);
            heroFacts.gallery = gallery.filter((u, i) => gallery.findIndex((x) => normalize(x) === normalize(u)) === i).slice(1, 4);
          }
          // Bundle pickers (Kaching and similar apps) render outside the light
          // DOM the snapshot keeps: the archive's rendered page still has them.
          if (page === "content" && !heroFacts.price && !heroFacts.offer) {
            const rendered = await readFile(path.join(source.visualArchive, view, "rendered.html"), "utf8").catch(() => "");
            const h1 = rendered && parseHTML(rendered).document.querySelector("h1");
            const section = h1 && h1.closest("section");
            if (section) heroFacts.offer = sourceOffer(section, heroFacts);
          }
          if (page === "content" && heroFacts.usps.length)
            salesHeroUsps.set(
              competitor + "/" + view,
              heroFacts.uspGroups || heroFacts.usps.map((b) => [b]),
            );
          // No quoted testimonial: the first real customer comment from the
          // competitor's testimonials/reviews section fills the hero comment.
          const heroUsed = new Set([...heroFacts.usps, heroFacts.promise, heroFacts.price, heroFacts.cta, ...(heroFacts.ctaExtra ?? []), heroFacts.caption].filter(Boolean).map((b) => b!.id));
          if (page === "content" && !semanticMap)
            heroFacts.review = discovered.find((b) => {
              const t = plain(b.source);
              const e = metadataDoc.querySelector(`[data-funnel-block="${b.id}"]`);
              return b.kind === "html" && !heroUsed.has(b.id) && t.length > 70 && t.length < 420 && heroRegion.contains(e) &&
                FIRST_PERSON.test(t) && !MONEY.test(t) && !e?.closest("h1,h2,h3,table,a,button,details,[class*=faq i]");
            }) || discovered.find((b) => {
              const t = plain(b.source);
              const e = metadataDoc.querySelector(`[data-funnel-block="${b.id}"]`);
              return b.kind === "html" && t.length > 70 && t.length < 420 && !heroRegion.contains(e) &&
                Boolean(e?.closest('[class*="review" i],[class*="testimonial" i],[class*="social-proof" i]')) &&
                !e?.closest("h1,h2,h3,table,a,button,details,[class*=faq i]");
            });
          // Reviewer names of the competitor's quoted reviews (for our hero review card).
          if (page === "content")
            for (const b of discovered) {
              if (b.kind !== "html" || !opensQuote(plain(b.source)) || plain(b.source).length <= 70) continue;
              const e = metadataDoc.querySelector(`[data-funnel-block="${b.id}"]`);
              const name = e && sourceReviewer(e);
              if (name) (heroFacts.reviewers ||= {})[b.id] = name;
            }
          (context[view] as Record<string, unknown>).heroFacts = {
            usps: heroFacts.usps.map((b) => b.id),
            promise: heroFacts.promise?.id,
            price: heroFacts.price?.id,
            cta: heroFacts.cta?.id,
            ctaExtra: heroFacts.ctaExtra?.map((b) => b.id),
            caption: heroFacts.caption?.id,
            review: heroFacts.review?.id,
            discountPercent: heroFacts.discountPercent,
            offer: heroFacts.offer,
          };
          const workingSource = {
            ...source,
            blocks: discovered,
            media: [
              ...(heroImage
                ? [
                    {
                      id: "visualHero",
                      kind: "image" as const,
                      // Overrides are keyed by the captured URL, not the archive path.
                      url:
                        original.snapshot.occurrences.find(
                          (o) =>
                            o.kind === "image" &&
                            o.node === heroImage.getAttribute("data-visual-node"),
                        )?.url ||
                        heroImage.getAttribute("src") ||
                        "",
                    },
                  ]
                : []),
              ...source.media,
            ],
          };
          const body = sourceBody(original, page as "advertorial" | "content", semanticMap, source, view);
          (context[view] as Record<string, unknown>).transformations =
            body.actions;
          for (const image of [...body.main.querySelectorAll("img")]) {
            const occurrence = original.snapshot.occurrences.find(
              (o) =>
                o.node === image.getAttribute("data-visual-node") &&
                o.kind === "image",
            );
            const override =
              stage !== "source" &&
              occurrence &&
              p.assetOverrides?.[normalize(occurrence.url)];
            if (override) image.setAttribute("src", "project:" + override);
          }
          if (stage !== "source") videosToGifs(body.main, original.snapshot, p);
          const components = visual.components || {};
          if (components.navbarStyles?.[view]) {
            const style = d.createElement("style");
            style.textContent = components.navbarStyles[view];
            d.body.append(style);
          }
          if (components.sidebarStyles?.[view] && components.sidebar) {
            const sidebar = d.querySelector(components.sidebar);
            if (sidebar) {
              const style = d.createElement("style");
              style.textContent = components.sidebarStyles[view];
              sidebar.append(style);
            }
          }
          const sourceBlocks = annotateEditorial(
            body.main,
            workingSource,
            view,
          );
          for (const block of sourceBlocks) {
            if (block.kind !== 'html') continue;
            const element = body.main.querySelector(block.textNode === undefined ? `[data-funnel-block="${block.id}"]` : `[data-funnel-text~="${block.id}"]`);
            // Step numbers and figures keep the competitor's own size and font (see isFigure).
            if (element && !element.closest('a.btn,a.btn-v2,button') && !isFigure(visibleText(element))) element.setAttribute('data-editorial-type',block.role==='headline'?'headline':'text');
          }
          if (stage !== "source" && page === "advertorial" && p.authorImage) {
            const byline = sourceBlocks.find((b) =>
              /^(Av |By |Door |Von |Par |Por )/i.test(plain(b.source)),
            );
            const label =
              byline &&
              body.main.querySelector(`[data-funnel-block="${byline.id}"]`);
            if (label) {
              const position = original.snapshot.nodes.find(
                (n) => n.id === label.getAttribute("data-visual-node"),
              )?.rect;
              const candidates = [...body.main.querySelectorAll("img")].filter(
                (e) => {
                  const r = original.snapshot.nodes.find(
                    (n) => n.id === e.getAttribute("data-visual-node"),
                  )?.rect;
                  return (
                    r &&
                    position &&
                    r.width > 20 &&
                    r.width < 150 &&
                    Math.abs(r.y - position.y) < 120
                  );
                },
              );
              for (const image of candidates)
                image.setAttribute("src", "project:" + p.authorImage);
            }
          }
          if (page === "advertorial")
            applyEditorialDesign(
              body,
              original,
              sourceBlocks,
              components,
              view,
            );
          if (
            stage !== "source" &&
            p.theme?.button &&
            /^#[a-f0-9]{3,8}$/i.test(p.theme.button)
          )
            for (const e of [...body.main.querySelectorAll("a.btn,a.btn-v2")])
              (e as HTMLElement).style.background = p.theme.button;
          let sidebarUsps: TextBlock[] = [];
          if (page === "advertorial" && body.sidebar) {
            const column = metadataDoc.querySelector(`[data-visual-node="${body.sidebar}"]`);
            sidebarUsps = discovered.filter((b) => {
              const e = column?.querySelector(
                b.textNode !== undefined ? `[data-funnel-text~="${b.id}"]` : `[data-funnel-block="${b.id}"]`,
              );
              const t = plain(b.source);
              return Boolean(e) && b.kind === "html" && t.length >= 12 && t.length <= 100 &&
                t.split(/\s+/).length >= 3 && !/:$/.test(t) && !opensQuote(t) &&
                !e!.closest('a,button,[class*="btn" i]');
            });
            (context[view] as Record<string, unknown>).sidebarUsps = sidebarUsps.map((b) => b.id);
          }
          let sidebarGroups = sidebarUsps.map((b) => [b]);
          // No benefits in the competitor's advertorial: its own Sales Page hero
          // USPs (the same product's claims), so both pages say the same. Copies
          // with their own ids: Sales Page ids can name other advertorial texts.
          const borrowed = page === "advertorial" && !sidebarGroups.length
            ? salesHeroUsps.get(competitor + "/" + view)
            : undefined;
          if (borrowed) {
            sidebarGroups = borrowed.map((group) =>
              group.map((b) => ({ ...b, id: "su" + sha("sales-hero-usp" + b.id + b.source) })),
            );
            for (const b of sidebarGroups.flat())
              if (!blocks.some((x) => x.id === b.id)) blocks.push(b);
            (context[view] as Record<string, unknown>).sidebarUsps = sidebarGroups.flat().map((b) => b.id);
            (context[view] as Record<string, unknown>).sidebarUspsFrom = "content-hero";
          }
          if (stage !== "source")
            fillShellFields(d, components, p, template, page, view, sidebarGroups);
          if (stage !== "source" && /^#[0-9a-f]{6}/i.test(p.colour || "")) {
            // Hero USP check seals and the alternating feature backgrounds take the
            // theme colour (user's hand edits on Enery Saver, 2026-12-20).
            const check = (components.themeChecks || []).length ? await ensureThemeCheck(project, p.colour) : null;
            for (const selector of check ? components.themeChecks : [])
              for (const img of [...d.querySelectorAll(selector)]) {
                img.setAttribute("src", "project:" + check);
                for (const a of ["srcset", "data-src", "data-srcset"]) img.removeAttribute(a);
              }
            for (const selector of components.featureTints || [])
              for (const e of [...d.querySelectorAll(selector)])
                (e as HTMLElement).style.backgroundColor = p.colour.slice(0, 7) + "21";
          }
          let slot: Element | undefined;
          if (page === "advertorial") {
            slot = d.querySelector(components.articleSlot) || undefined;
            if (!slot)
              throw Error(
                "Advertorial: articleSlot inexistente na biblioteca validada",
              );
            slot.replaceChildren();
          } else {
            const hero = d.querySelector(components.hero);
            if (!hero)
              throw Error(
                "Sales Page: hero inexistente na biblioteca validada",
              );
            fillHeroTrust(d, {
              ...p,
              heroRating: p.heroRating || semanticMap?.hero.rating,
              heroReviewCount: p.heroReviewCount || semanticMap?.hero.reviewCount,
            }, workingSource, components, stage !== "source");
            if (stage !== "source") {
              fillHero(hero, p, workingSource, components.heroTypography, heroFacts);
              hideIconOnlyRows(hero);
            }
            else {
              const raw = parseHTML(original.html).document;
              const node = original.snapshot.nodes.find(
                (n) =>
                  ["H1", "H2", "P"].includes(n.tag) &&
                  n.rect.width > 0 &&
                  n.text.length > 20 &&
                  parseFloat(n.style["font-size"]) >= 24,
              );
              const originalHeading =
                node && raw.querySelector(`[data-visual-node="${node.id}"]`);
              const field = [...hero.querySelectorAll("p")].find((e) =>
                /Function\/Promise/.test(e.textContent || ""),
              );
              if (field && originalHeading)
                field.innerHTML = originalHeading.innerHTML;
            }
            const row = hero.closest(".row-column");
            if (!row) throw Error("Sales Page: coluna da hero inexistente");
            let heroWrapper = hero;
            while (heroWrapper.parentElement !== row)
              heroWrapper = heroWrapper.parentElement!;
            const features = fillFeatureComponents(
              d,
              body,
              original.snapshot,
              components.bodyFeatures || [],
              semanticMap,
            );
            const leadingProof: Element[] = [];
            if (semanticMap && features.length) {
              const firstFeature = semanticMap.sections.findIndex(section => section.role === "feature");
              const proofSections = semanticMap.sections.slice(0, firstFeature).filter(section => section.role === "press");
              const mapped = new MappedView(semanticMap, body.main, original.snapshot);
              for (const section of proofSections) {
                const proof = d.createElement("div");
                proof.setAttribute("data-source-section", section.name);
                proof.setAttribute("style", "display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:12px;width:100%");
                for (const n of section.items) {
                  const source = mapped.get(n)?.element;
                  if (!source) continue;
                  const copy = semanticMap.kinds[n - 1] === "text" ? mapped.copy(n, "p") : source.cloneNode(true) as Element;
                  if (copy) {
                    if (copy.matches("img,video"))
                      copy.setAttribute("style", pressImageStyle(original.snapshot, source));
                    else (copy as HTMLElement).style.maxWidth = "100%";
                    proof.append(copy);
                  }
                }
                if (proof.children.length) {
                  leadingProof.push(proof);
                  const consumed = new Set(section.items);
                  mapped.cut(n => consumed.has(n));
                }
              }
            }
            (context[view] as Record<string, unknown>).mappedFeatures =
              features.map((e) => {
                const target = e.querySelector("[data-source-section]") || e;
                return {
                  source: target.getAttribute("data-source-section"),
                  template: target.className,
                };
              });
            // The template's own reviews block (after the features) stays; it is
            // filled with the competitor's reviews once they are read (fillTopReviews).
            let topReviews = components.topReviews?.block
              ? row.querySelector(components.topReviews.block)
              : null;
            while (topReviews && topReviews.parentElement !== row)
              topReviews = topReviews.parentElement;
            row.replaceChildren(heroWrapper, ...leadingProof, ...features, ...(topReviews ? [topReviews] : []));
            const footer = d.querySelector(components.footer);
            const keep = new Set<Element>([
              ...(((components.navbar || []) as string[])
                .map((s) => d.querySelector(s))
                .filter(Boolean) as Element[]),
              sectionOf(hero),
              ...(footer ? [sectionOf(footer)] : []),
            ]);
            if (components.sticky) {
              const sticky = d.querySelector(components.sticky);
              if (sticky) keep.add(sectionOf(sticky));
            }
            for (const e of [...(d.querySelector("main") || d.body).children])
              if (e.tagName !== "STYLE" && !keep.has(e)) e.remove();
            if (footer) {
              let f = footer;
              const section = sectionOf(footer);
              while (f !== section && f.parentElement) {
                for (const sibling of [...f.parentElement.children])
                  if (sibling !== f && sibling.tagName !== "STYLE")
                    sibling.remove();
                f = f.parentElement;
              }
            }
            slot = d.createElement("div");
            slot.setAttribute("data-component", "editorial-body");
            (slot as HTMLElement).style.width = "100%";
            sectionOf(hero).after(slot);
          }
          let plan = options.adaptation;
          if(semanticMap)for(const button of [...body.main.querySelectorAll('.btn,.btn-v2')]){
            if(!button.querySelector('.btn-headline')&&button.querySelector('.btn-sub-headline'))
              (button.closest('.btn-container')||button).remove();
          }
          if (semanticMap && page === 'content' && !['template','source'].includes(stage))
            { adaptMappedCommerce(body.main,semanticMap,original.snapshot,p,components.adaptationCatalogue||{},view); finishComparison(body.doc,p); }
          if (semanticMap && page === 'content' && !['template','source'].includes(stage))
            adaptMappedReviews(body.main,semanticMap,original.snapshot,components.adaptationCatalogue||{},view,await ensureMarketFlags(project,projectLocale(project)));
          if(semanticMap && page==='content'){
            const sample=components.topReviews?.block&&d.querySelector(components.topReviews.block);
            if(sample)hideOptional(sample);
            const stars=await ensureReviewStars(project);
            for(const image of body.main.querySelectorAll('[data-library-adapted="reviews"] img[alt="★★★★★"]'))image.setAttribute('src','project:'+stars);
          }
          // Competitor comments and comparison tables go into OUR components by
          // code, before (and instead of) any AI operation on the same nodes.
          if (!semanticMap && page === "content" && !["template", "source"].includes(stage)) {
            const library = adaptLibraryComponents(
              body.main,
              components.adaptationCatalogue || {},
              view,
              await ensureMarketFlags(project, plan?.locale || projectLocale(project)),
              libraryMemory,
            );
            (context[view] as Record<string, unknown>).libraryAdaptation = library;
            const stars = [...body.main.querySelectorAll('[data-library-adapted="reviews"] img[alt="★★★★★"]')];
            if (stars.length) {
              const rel = await ensureReviewStars(project);
              for (const img of stars) img.setAttribute("src", "project:" + rel);
            }
            // Sections already placed by code (hero, the 4 template features,
            // reviews) are gone from the source: AI operations on them drop out.
            if (plan)
              plan = {
                ...plan,
                pages: {
                  ...plan.pages,
                  [page]: { operations: withoutConsumed(plan.pages[page]?.operations || [], body.main, view) },
                },
              };
          }
          if (!semanticMap && stage === "final" && plan) {
            (context[view] as Record<string, unknown>).adaptation =
              await applyVisualAdaptation(
                body.doc,
                body.main,
                source.visualArchive,
                page,
                view,
                plan,
                components.adaptationCatalogue || {},
                workingSource.blocks,
                p.productName,
                { document: d, slots: components.adaptationSlots || {} },
                await ensureMarketFlags(project, plan.locale),
              );
            finishComparison(body.doc, p);
            for (const candidate of workingSource.blocks) {
              const marker =
                candidate.textNode !== undefined
                  ? `[data-funnel-text~="${candidate.id}"]`
                  : `[data-funnel-${candidate.kind === "html" ? "block" : candidate.attribute}="${candidate.id}"]`;
              if (
                !sourceBlocks.some((b) => b.id === candidate.id) &&
                (body.main.querySelector(marker) || d.querySelector(marker))
              )
                sourceBlocks.push(candidate);
            }
          }
          // After the AI plan: the competitor's reviews are now in our components.
          if (!semanticMap && page === "content" && !["template", "source"].includes(stage))
            (context[view] as Record<string, unknown>).topReviews = fillTopReviews(
              d,
              body.main,
              components.topReviews,
              p,
              workingSource,
              await ensureMarketFlags(project, plan?.locale || projectLocale(project)),
            );
          for (const b of sourceBlocks)
            if (!blocks.some((x) => x.id === b.id)) blocks.push(b);
          for (const e of [...d.querySelectorAll("[data-funnel-block],[data-funnel-text]")]) {
            const ids = [
              e.getAttribute("data-funnel-block"),
              ...(e.getAttribute("data-funnel-text") || "").split(/\s+/),
            ].filter(Boolean);
            for (const id of ids) {
              const b = workingSource.blocks.find((b) => b.id === id);
              if (b && !blocks.some((x) => x.id === b.id)) blocks.push(b);
            }
          }
          const scopeId = `source-${page}-${view}`;
          extractLibraryStyles(body.doc.body, libraryStyles, libraryPrefix);
          const sourceAliases = fontAliases([...body.doc.querySelectorAll('style')].map(e=>e.textContent||''),'source-font-'+sha(source.visualArchive+'/'+view));
          applyInlineFontAliases(body.doc.body,sourceAliases);
          const sourceStyles = [...body.doc.querySelectorAll("style")].map(
            (e) => rewriteFontDeclarations(e.textContent || "",sourceAliases),
          );
          body.doc.querySelectorAll("style").forEach((e) => e.remove());
          const wrapper = sourceWrapper(d, body.doc.body, body.doc, scopeId,sourceAliases);
          const retainedText = visibleText(body.main).trim();
          const retainedMedia = body.main.querySelector('img,video,picture,svg,canvas');
          const retainedBackground = original.snapshot.occurrences.some(o => o.kind === 'background' && body.main.querySelector(`[data-visual-node="${o.node}"]`));
          if (retainedText || retainedMedia || retainedBackground) slot.append(wrapper);
          (context[view] as Record<string, unknown>).remainingSource = {textLength:retainedText.length,media:Boolean(retainedMedia),background:retainedBackground};
          // Keep source rules inside its subtree; template styles remain untouched.
          for (const style of sourceStyles) {
            const n = d.createElement("style");
            n.setAttribute("data-composition-source-style", "true");
            n.textContent = scopeRules(
              style,
              `[data-composition-scope="${scopeId}"]`,
              "[data-library-instance]",
            );
            d.head.append(n);
          }
        } else if (stage !== "template" && !fixed)
          throw Error("Arquivo visual original em falta: " + page);
        if (!["template", "source"].includes(stage)) {
          authorizedTemplateText(d, p);
          nativeDisclosures(d);
          if (!fixed) templateTranslationBlocks(d.body, p.locale || projectLocale(project), blocks);
        }
        // Checkout, upsells and thank-you pages: our logo and the funnel colour too.
        if (fixed && !["template", "source"].includes(stage)) brandFixedPage(d, visual.components || {}, p);
        for (const image of [...d.querySelectorAll('img[src^="project:"]')]) {
          const url = image.getAttribute("src")!;
          let ref = media.find((m) => m.url === url);
          if (!ref) {
            ref = { id: "vp" + (media.length + 1), url, kind: "image" };
            media.push(ref);
          }
          image.setAttribute("data-funnel-media", ref.id);
          image.setAttribute(
            "src",
            "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==",
          );
        }
        for (const a of [...d.querySelectorAll("a")]) {
          const original =
            a.getAttribute("data-original-href") ||
            a.getAttribute("href") ||
            "";
          if (original === "#next-step" || a.matches(".btn,.btn-v2"))
            a.setAttribute(
              "href",
              `/api/workflows/${id}/translation/preview/${competitor}/${page === "advertorial" ? "content" : page === "content" ? "checkout" : page}`,
            );
        }
        extractLibraryStyles(d.body, libraryStyles, libraryPrefix);
        for (const [instance, styles] of libraryStyles) {
          const componentRoot = d.querySelector(`[data-library-instance="${instance}"]`)!;
          const componentFaces = styles.flatMap(css=>[...css.matchAll(/@font-face\s*\{[^}]*\}/gi)].map(m=>m[0]));
          const componentAliases = fontAliases(styles,'library-font-'+sha(componentFaces.join('\n')));
          componentRoot.setAttribute('data-font-aliases',JSON.stringify(componentAliases));
          applyInlineFontAliases(componentRoot,componentAliases,componentRoot);
          const rootClasses = (componentRoot.className || "").toString().split(/\s+/).filter(c => /^(?:el-|container_|section_wrapper_)\d+$/.test(c));
          let componentCss = templateBaseStyles + "\n" + styles.map(css=>rewriteFontDeclarations(css,componentAliases)).join("\n");
          // A scoped selector cannot climb through its root. Express selectors
          // that originally named that root as :scope, including its width rule.
          for (const token of rootClasses)
            componentCss = componentCss.replace(new RegExp("\\." + token + "(?![\\w-])", "g"), ":scope");
          const style = d.createElement("style");
          style.setAttribute("data-composition-source-style", "true");
          style.textContent = scopeRules(
            componentCss,
            `[data-library-instance="${instance}"]`,
            ":scope [data-library-instance]",
          );
          d.head.append(style);
        }
        captures[view] = "<!doctype html>\n" + d.documentElement.outerHTML;
      }
      // Two independent DOMs are intentionally kept, not collapsed or deduplicated.
      const combined = parseHTML(captures.desktop).document;
      const mobile = parseHTML(captures.mobile).document;
      const desktopSourceStyles = [
          ...combined.querySelectorAll("style[data-composition-source-style]"),
        ].map((e) => e.textContent || ""),
        mobileSourceStyles = [
          ...mobile.querySelectorAll("style[data-composition-source-style]"),
        ].map((e) => e.textContent || "");
      const styles = [
        ...combined.querySelectorAll(
          "style:not([data-composition-source-style])",
        ),
      ].map((e) => e.textContent || "");
      const mobileStyles = [
        ...mobile.querySelectorAll(
          "style:not([data-composition-source-style])",
        ),
      ].map((e) => e.textContent || "");
      combined.querySelectorAll("style").forEach((e) => e.remove());
      mobile.querySelectorAll("style").forEach((e) => e.remove());
      // Radio groups outside a <form> otherwise share one document-wide name:
      // the hidden mobile variant unchecks the visible desktop selection.
      for (const [doc, variant] of [
        [combined, "desktop"],
        [mobile, "mobile"],
      ] as const)
        for (const radio of [
          ...doc.querySelectorAll('input[type="radio"][name]'),
        ])
          radio.setAttribute(
            "name",
            variant + "-" + radio.getAttribute("name"),
          );
      const wrap = (doc: Document) =>
        `<div data-original-html ${[...doc.documentElement.attributes]
          .filter((a) => !a.name.startsWith("data-visual"))
          .map((a) => a.name + '="' + esc(a.value) + '"')
          .join(" ")}><div data-original-body ${[...doc.body.attributes]
          .filter((a) => !a.name.startsWith("data-visual"))
          .map((a) => a.name + '="' + esc(a.value) + '"')
          .join(" ")}>${doc.body.innerHTML}</div></div>`;
      const desktopBody = wrap(combined),
        mobileBody = wrap(mobile);
      combined.body.innerHTML = `<div data-visual-layout="desktop">${desktopBody}</div><div data-visual-layout="mobile">${mobileBody}</div>`;
      // Root rules now target the mirrored template html/body. Reset the *real*
      // browser body too, otherwise its default 8px margin alters every page.
      combined.documentElement.removeAttribute("style");
      combined.body.removeAttribute("style");
      combined.documentElement.setAttribute("style", "margin:0;padding:0");
      combined.body.setAttribute("style", "margin:0;padding:0");
      // Scope per-viewport rules as well: separate captures can have dynamic inline CSS.
      const css = combined.createElement("style");
      css.textContent =
        '@media(min-width:768px){' +
        styles
          .map((s) =>
            scopeRules(
              s,
              '[data-visual-layout="desktop"]',
              "[data-composition-scope],[data-library-instance]",
            ),
          )
          .join("\n") +
        "\n}\n@media(max-width:767px){" +
        mobileStyles
          .map((s) =>
            scopeRules(
              s,
              '[data-visual-layout="mobile"]',
              "[data-composition-scope],[data-library-instance]",
            ),
          )
          .join("\n") +
        "\n}\n@media(min-width:768px){" +
        desktopSourceStyles.join("\n") +
        "\n}\n@media(max-width:767px){" +
        mobileSourceStyles.join("\n") + "\n}" +
        '\n[data-visual-layout="mobile"]{display:none}@media(max-width:767px){[data-visual-layout="desktop"]{display:none}[data-visual-layout="mobile"]{display:block}}';
      const fontFaces = new Map<string,string>();
      css.textContent = css.textContent.replace(/\.faq\.active\b/g, ".faq:is(.active,[open])");
      css.textContent = css.textContent.replace(/\.faq:not\(\.active\)/g, ".faq:not(.active,[open])");
      const extractedFonts = extractFontFaces(css.textContent);
      css.textContent = extractedFonts.css;
      for (const {css:face,conditions} of extractedFonts.faces) {
        const declaration = combined.createElement('span');
        declaration.setAttribute('style',face.slice(face.indexOf('{')+1,-1).replace(/url\(\s*["']?([^"')]+)["']?\s*\)/g, (all,url:string) => {
          const relative = assets[url.split('/').pop() || ''];
          const digest = relative && path.basename(relative).match(/^[a-f0-9]{64}/)?.[0];
          if (digest) return `url(content:${digest})`;
          if (url.startsWith('data:')) return `url(content:${createHash('sha256').update(Buffer.from(url.slice(url.indexOf(',')+1),'base64')).digest('hex')})`;
          return all;
        }));
        const style = declaration.style;
        const family = style.getPropertyValue('font-family').replace(/["']/g,'').trim().toLowerCase();
        const descriptor = (key:string,fallback:string) => (style.getPropertyValue(key)||fallback).replace(/\s+/g,'').replace(/["']/g,'');
        const weight = descriptor('font-weight','400').replace(/^normal$/,'400').replace(/^bold$/,'700');
        const key = JSON.stringify([conditions.map(c=>c.replace(/\s+/g,' ')),family,weight,descriptor('font-style','normal'),descriptor('font-stretch','normal'),descriptor('unicode-range','U+0-10FFFF'),descriptor('font-feature-settings','normal'),descriptor('font-variation-settings','normal'),descriptor('size-adjust','100%'),descriptor('ascent-override','normal'),descriptor('descent-override','normal'),descriptor('line-gap-override','normal'),descriptor('src','')]);
        if (!fontFaces.has(key)) fontFaces.set(key,conditions.reduceRight((rule,condition)=>condition+'{'+rule+'}',face));
      }
      const fonts = combined.createElement("style");
      fonts.setAttribute("data-composition-fonts", "true");
      fonts.textContent = [...fontFaces.values()].join("\n")+'\n'+await localPoppinsFontCss();
      context.fontDefinitions = [...fontFaces.keys()];
      combined.head.append(fonts, css);
      if (stage !== 'template' && ['advertorial','content'].includes(page)) {
        const typography = combined.createElement('style');
        typography.setAttribute('data-editorial-typography-policy','true');
        typography.textContent = editorialTypographyCss;
        combined.head.append(typography);
        context.editorialTypography = editorialTypographyPolicy;
      }
      const usedBlocks = blocks.filter((b) =>
        combined.querySelector(
          b.textNode !== undefined
            ? `[data-funnel-text~="${b.id}"]`
            : `[data-funnel-${b.kind === "html" ? "block" : b.attribute}="${b.id}"]`,
        ),
      );
      context.replacedTextFields = blocks
        .filter((b) => !usedBlocks.includes(b))
        .map((b) => ({
          id: b.id,
          source: b.source,
          reason:
            "Original field replaced by a Library component/approved field; not sent for translation.",
        }));
      // Template <title> placeholders (DESCRIBE_ADV_ARTICLE, ProductName™ …) show in the tab.
      const title = combined.querySelector("head > title");
      if (stage === "final" && title && templatePlaceholders.some(([r]) => r.test(title.textContent || "")))
        title.textContent = p.productName;
      const leftovers = stage === "final" ? templateLeftovers(combined, p.storeEmail) : [];
      context.templateLeftovers = leftovers;
      pages.push({
        competitor,
        page,
        directory: "",
        fixed: !["advertorial", "content"].includes(page),
        capture: {
          url: source?.url || "",
          title: p.productName,
          language: "",
          html: "<!doctype html>\n" + combined.documentElement.outerHTML,
          css: "",
          blocks: usedBlocks,
          media,
          limitations: leftovers.map(
            (l) => `${page} · texto de exemplo do template por preencher (${l.label}): ${l.samples.join(" | ")}`,
          ),
          localAssets: assets,
          visualVariants: captures,
          visualContext: context,
          ...(!["template", "source"].includes(stage) &&
          ["advertorial", "content"].includes(page)
            ? {
                approvedFacts: {
                  sourceBrand: p.sourceBrand,
                  productName: p.productName,
                  storeEmail: p.storeEmail,
                  bundleText: p.bundleText,
                  guaranteeDays: p.guaranteeDays,
                },
              }
            : {}),
        },
      });
    }
  // Callers get the pages in the usual order (the Sales Page was composed first).
  return pages.sort(
    (a, b) =>
      scope.indexOf(a.competitor) - scope.indexOf(b.competitor) ||
      pageOrder.indexOf(a.page as FinalPage) - pageOrder.indexOf(b.page as FinalPage),
  );
}
