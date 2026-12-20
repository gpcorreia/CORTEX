import { materializeVisualArchive } from "../backend/services/visualComposition.js";
import { chromium } from "playwright";
const browser = await chromium.launch({ channel: "chrome" });
let cssPage: any;
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { parseHTML } from "linkedom";
const typographyTargets: any = {
  advertorial: { desktop: {}, mobile: {} },
  content: { desktop: {}, mobile: {} },
};
const root = path.resolve("tmp/section4-visual-integration"),
  project = path.join(root, "projects/liviara-test-nl-nl"),
  library = path.resolve(
    "funnelish-library/auditoria-templates-louvidian/Templates",
  ),
  catalogue: any = { advertorial: {}, content: {} },
  referenceData: any = {
    ad: {
      url: "https://www.louvidian.com/liviara/advertorial",
      locale: "nl-NL",
      components: {},
    },
    sales: {
      url: "https://www.louvidian.com/liviara/product",
      locale: "nl-NL",
      components: {},
    },
  };
const text = (e: Element) => {
  const c = e.cloneNode(true) as Element;
  c.querySelectorAll("style,script").forEach((e) => e.remove());
  return c.textContent.replace(/\s+/g, " ").trim();
};
const find = (d: Document, needle: string) =>
  [...d.querySelectorAll("p,h1,h2,h3")].find((e) =>
    e.textContent.includes(needle),
  )!;
const direct = (e: Element, parent: Element) => {
  while (e.parentElement && e.parentElement !== parent) e = e.parentElement;
  return e;
};
async function record(
  key: string,
  page: "advertorial" | "content",
  view: string,
  original: Element,
  source: any,
  options: any = {},
) {
  const clone = original.cloneNode(true) as Element,
    d = parseHTML("<html><body></body></html>").document;
  d.body.append(clone);
  const fields: Record<string, string> = {},
    images: Record<string, string> = {};
  let counter = 0;
  const next = () => "f" + ++counter;
  if (/^(narrative-|feature-)|^science$/.test(key))
    for (const e of clone.querySelectorAll("p,h1,h2,h3,h4,h5,h6")) {
      const node = source.snapshot.nodes.find(
        (n: any) => n.id === e.getAttribute("data-visual-node"),
      );
      const size = parseFloat(node?.style["font-size"] || "0");
      if (
        !e.closest("a.btn,a.btn-v2,button") &&
        (size >= 16 || /^H[1-6]$/.test(e.tagName))
      )
        e.setAttribute(
          "data-editorial-type",
          size >= 24 || /^H[1-6]$/.test(e.tagName) ? "headline" : "text",
        );
    }
  for (const e of clone.querySelectorAll("[data-editorial-type]")) {
    const id = e.getAttribute("data-visual-node");
    if (id)
      typographyTargets[page][view][id] = e.getAttribute("data-editorial-type");
  }
  const candidates =
    "p,h1,h2,h3,h4,h5,h6,li,blockquote,summary,label,.faq-title";
  if (key.startsWith("narrative-"))
    for (const e of [...clone.querySelectorAll(".paragraph-inner")])
      if (e.textContent.trim() && !e.querySelector("img,svg,style,script")) {
        const id = next();
        fields[id] = e.innerHTML;
        e.setAttribute("data-component-field", id);
        e.innerHTML = "{{" + id + "}}";
      }

  for (const e of [...clone.querySelectorAll(candidates)])
    if (
      !e.closest("[data-component-field]") &&
      !e.querySelector(candidates) &&
      !e.querySelector("div,img,svg,input,textarea") &&
      e.textContent.trim()
    ) {
      const id = next();
      fields[id] = e.innerHTML;
      e.setAttribute("data-component-field", id);
      e.innerHTML = "{{" + id + "}}";
    }
  for (const e of [clone, ...clone.querySelectorAll("*")])
    if (!e.closest("[data-component-field],style,script,svg,textarea,option"))
      [...e.childNodes].forEach((n, i) => {
        if (n.nodeType === 3 && n.textContent?.trim()) {
          const id = next();
          fields[id] = n.textContent;
          e.setAttribute("data-component-text-" + id, String(i));
          n.nodeValue = "{{" + id + "}}";
        }
      });
  for (const e of [
    clone,
    ...clone.querySelectorAll("[placeholder],[alt],[title],[aria-label]"),
  ])
    for (const attr of ["placeholder", "alt", "title", "aria-label"]) {
      const value = e.getAttribute(attr);
      if (value) {
        const id = next();
        fields[id] = value;
        e.setAttribute("data-component-attribute-" + id, attr);
        e.setAttribute(attr, "");
      }
    }
  for (const [index, image] of [...clone.querySelectorAll("img")].entries()) {
    const rawId = image.getAttribute("data-visual-node"),
      occ = source.snapshot.occurrences.find(
        (o: any) => o.node === rawId && o.kind === "image",
      ),
      resource = source.manifest.resources.find((r: any) => r.url === occ?.url);
    const id = "i" + index;
    image.setAttribute("data-component-image", id);
    if (resource?.file) {
      const file = resource.frozenFile || resource.file,
        relative = "funil/approved-reference-assets/" + path.basename(file);
      await mkdir(path.dirname(path.join(project, relative)), {
        recursive: true,
      });
      await copyFile(
        path.join(source.pointer.directory, file),
        path.join(project, relative),
      );
      images[id] = relative;
    }
    image.setAttribute(
      "src",
      "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==",
    );
  }
  await cssPage.evaluate("globalThis.__name = fn => fn");
  const externalCss = await cssPage.evaluate((id: string) => {
    const root = document.querySelector('[data-visual-node="' + id + '"]');
    if (!root) return "";
    const elements = [root, ...root.querySelectorAll("*")];
    const families = new Set(
      elements.flatMap((e) =>
        getComputedStyle(e)
          .fontFamily.split(",")
          .map((f) => f.trim().replace(/["']/g, "").toLowerCase()),
      ),
    );
    const filter = (rules: CSSRuleList): string =>
      [...rules]
        .map((r: any) => {
          if (r.selectorText) {
            try {
              return elements.some((e) => e.matches(r.selectorText))
                ? r.cssText
                : "";
            } catch {
              return "";
            }
          }
          if (
            r.type === 5 &&
            families.has(r.style.fontFamily.replace(/["']/g, "").toLowerCase())
          )
            return r.cssText;
          if (r.cssRules) {
            const inner = filter(r.cssRules);
            return inner
              ? r.cssText.slice(0, r.cssText.indexOf("{") + 1) + inner + "}"
              : "";
          }
          return "";
        })
        .join("\n");
    return [...document.styleSheets]
      .filter((sheet) => !root.contains(sheet.ownerNode))
      .map((sheet) => {
        try {
          return filter(sheet.cssRules);
        } catch {
          return "";
        }
      })
      .join("\n");
  }, original.getAttribute("data-visual-node"));
  if (externalCss) {
    const style = d.createElement("style");
    let css = externalCss;
    for (const match of [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)]) {
      const relative = source.materialized.assets[match[1].split("/").pop()!];
      if (relative) {
        const bytes = await readFile(path.join(project, relative));
        const mime = relative.endsWith(".woff2")
          ? "font/woff2"
          : relative.endsWith(".woff")
            ? "font/woff"
            : "application/octet-stream";
        css = css.replaceAll(
          match[1],
          "data:" + mime + ";base64," + bytes.toString("base64"),
        );
      }
    }
    style.textContent = css;
    clone.prepend(style);
  }
  const ids = new Set<string>();
  for (const e of [clone, ...clone.querySelectorAll("*")]) {
    for (const token of (e.className || "")
      .toString()
      .match(/(?:el-|container_|section_wrapper_)\d+/g) || [])
      ids.add(token);
    for (const a of [...e.attributes])
      if (
        a.name.startsWith("data-visual") ||
        a.name === "srcset" ||
        a.name === "loading" ||
        a.name.startsWith("data-src") ||
        /^on|^x-|^v-|^@/.test(a.name)
      )
        e.removeAttribute(a.name);
  }
  for (const style of [...clone.querySelectorAll("style")]) {
    style.textContent = style.textContent
      .replace(/\.(el-\d+|container_\d+|section_wrapper_\d+)/g, (all, id) =>
        ids.has(id) ? all : ":scope",
      )
      .replace(/:scope(?:\s+:scope)+/g, ":scope");
    if (
      [...style.textContent.matchAll(/url\(([^)]+)\)/g)].some(
        (m) =>
          !m[1]
            .trim()
            .replace(/^["']|["']$/g, "")
            .startsWith("data:"),
      )
    )
      throw Error("Non-self-contained CSS in " + key);
  }
  clone.setAttribute("data-library-component", key);
  const directory = path.join(
    library,
    page === "content" ? "sales-page" : page,
    "components/adaptation",
    key,
  );
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, view + ".html"), clone.outerHTML);
  catalogue[page][key] ||= { files: {}, inheritedStyle: {}, ...options };
  const inherited =
    source.snapshot.nodes.find(
      (n: any) => n.id === original.getAttribute("data-visual-node"),
    ) ||
    source.snapshot.nodes.find(
      (n: any) =>
        n.id ===
        source.document
          .querySelector(".el-643515 > .row-column")
          ?.getAttribute("data-visual-node"),
    );
  if (inherited)
    catalogue[page][key].inheritedStyle[view] = {
      "font-family": inherited.style["font-family"],
      color: inherited.style.color,
      "text-align": inherited.style["text-align"],
    };
  catalogue[page][key].files[view] =
    "components/adaptation/" + key + "/" + view + ".html";
  const ref = referenceData[page === "advertorial" ? "ad" : "sales"];
  if (view === "desktop") ref.components[key] = { fields, images };
  else {
    const desktop = ref.components[key];
    if (
      JSON.stringify(Object.keys(desktop.fields)) !==
      JSON.stringify(Object.keys(fields))
    )
      throw Error("Responsive field contract differs: " + key);
  }
}
for (const page of ["advertorial", "content"] as const) {
  const pointer = JSON.parse(
      await readFile(path.join(root, "manual-" + page + "-1200.json"), "utf8"),
    ),
    manifest = JSON.parse(
      await readFile(path.join(pointer.directory, "manifest.json"), "utf8"),
    );
  for (const view of ["desktop", "mobile"]) {
    cssPage = await browser.newPage();
    await cssPage.route("**/*", (route: any) => route.abort());
    const materialized = await materializeVisualArchive(
      pointer.directory,
      view,
      project,
      "catalogue",
    );
    await cssPage.setContent(
      materialized.html.replace(/a[0-9a-f]+-v(\d+)/g, "v$1"),
      { waitUntil: "domcontentloaded" },
    );
    const snapshot = JSON.parse(
        await readFile(
          path.join(pointer.directory, view, "snapshot.json"),
          "utf8",
        ),
      ),
      d = parseHTML(
        await readFile(
          path.join(pointer.directory, view, "preview.html"),
          "utf8",
        ),
      ).document,
      source = { pointer, manifest, snapshot, document: d, materialized };
    if (page === "advertorial") {
      for (const [key, eid] of [
        ["narrative-intro", "773664"],
        ["narrative-story", "567116"],
        ["narrative-attempts", "240895"],
        ["narrative-discovery", "775730"],
        ["narrative-proof", "816005"],
        ["narrative-resolution", "237017"],
        ["narrative-guarantee", "220941"],
      ])
        await record(
          key,
          page,
          view,
          d.querySelector(`[data-eid="${eid}"]`)!,
          source,
          { articleFullBleed: 10 },
        );
      const title = find(d, "Zo kwam ik");
      typographyTargets[page][view][title.getAttribute("data-visual-node")!] =
        "headline";
      const subtitle = find(d, "Ik had nooit gedacht");
      if (subtitle)
        typographyTargets[page][view][
          subtitle.getAttribute("data-visual-node")!
        ] = "text";
      const col = title.closest(".row-column")!,
        guarantee = direct(find(d, "100% geld-terug-garantie"), col),
        all = [...col.children],
        guaranteeIndex = all.indexOf(guarantee);
      const blue = [...col.querySelectorAll(".custom")]
        .find((e) => text(e).includes("Wat klanten over"))!
        .closest(".element-wrapper")!;
      await record("social-proof", page, view, blue, source, {
        articleFullBleed: 10,
      });
      const bodyButtons = [...col.querySelectorAll("a.btn")],
        lastBeforeGuarantee = bodyButtons
          .filter((e) => all.indexOf(direct(e, col)) < guaranteeIndex)
          .at(-1)!;
      const cta = lastBeforeGuarantee.closest(".element-wrapper")!;
      await record("editorial-cta", page, view, cta, source);
      const compound = d.createElement("div");
      compound.append(cta.cloneNode(true), guarantee.cloneNode(true));
      await record("offer-guarantee", page, view, compound, source, {
        articleFullBleed: 10,
      });
      const comments = d.createElement("div");
      for (const e of all.slice(guaranteeIndex + 1))
        comments.append(e.cloneNode(true));
      await record("comments", page, view, comments, source);
    } else {
      for (const [index, id] of [
        "684542",
        "194387",
        "120683",
        "662416",
      ].entries())
        await record(
          "feature-" + (index + 1),
          page,
          view,
          d.querySelector(".container_" + id)!.closest(".element-wrapper")!,
          source,
        );
      const science = find(d, "Wetenschappelijk ontwikkeld")
        .closest(".container-wrapper")!
        .closest(".element-wrapper")!;
      await record("science", page, view, science, source, {
        pageMaxWidth: 1170,
      });
      const reviews = find(d, "Je bent niet de enige").closest(
        "section",
      )!.parentElement!;
      await record("testimonials", page, view, reviews, source, {
        viewportWide: true,
      });
      const faq = find(d, "Veelgestelde vragen")
        .closest("section")!
        .parentElement!.cloneNode(true) as Element;
      const footer = faq.querySelector(".container_106691"),
        footerRow = footer?.closest(".section_row");
      footer?.closest(".element-wrapper")?.remove();
      if (footerRow) (footerRow as HTMLElement).style.paddingBottom = "0";
      await record("faq", page, view, faq, source, { viewportWide: true });
      const comment = d.querySelector(".cbox-513258-4")!.lastElementChild!;
      await record("hero-comment", page, view, comment, source);
    }
    await cssPage.close();
  }
}
await writeFile(
  path.join(root, "typography-reference-map.json"),
  JSON.stringify(typographyTargets, null, 2),
);
await browser.close();
await writeFile(
  path.join(library, "visual-adaptation-components.json"),
  JSON.stringify(catalogue, null, 2),
);
await mkdir(path.join(project, "funil"), { recursive: true });
await writeFile(
  path.join(project, "funil/approved-reference-components.json"),
  JSON.stringify(referenceData, null, 2),
);
console.log(
  "Catalogue",
  Object.keys(catalogue.advertorial),
  Object.keys(catalogue.content),
);
