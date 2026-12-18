import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { parseHTML } from "linkedom";
import type { TextBlock } from "./funnelCapture.js";
export interface VisualAdaptationPlan {
  version: 1;
  locale: string;
  productName?:string;
  captures: Record<string, string>;
  pages: Record<string, { operations: AdaptationOperation[] }>;
  references: Record<
    string,
    {
      url: string;
      locale: string;
      components: Record<
        string,
        { fields: Record<string, string>; images?: Record<string, string> }
      >;
    }
  >;
}
export interface AdaptationOperation {
  kind: "remove" | "replace" | "move" | "style";
  nodes: Record<string, string[]>;
  scope?: "source" | "template";
  slot?: string;
  intoSlot?: string;
  reason: string;
  evidence: string;
  component?: string;
  reference?: string;
  sourceFields?: Record<string, string|string[]>;
  before?: Record<string, string>;
  style?: Record<string, string>;
  paragraph?: boolean;
  aliases?: string[];
}
export async function readVisualAdaptation(
  project: string,
): Promise<VisualAdaptationPlan | null> {
  try {
    const p = JSON.parse(
      await readFile(
        path.join(project, "funil/visual-adaptation.json"),
        "utf8",
      ),
    );
    if (
      p.version !== 1 ||
      !p.locale ||
      !p.pages ||
      !p.captures ||
      !p.references
    )
      throw Error("Plano de adaptação visual inválido.");
    for (const page of Object.values(p.pages) as any[])
      for (const op of page.operations) {
        if (
          !["remove", "replace", "move", "style"].includes(op.kind) ||
          !op.reason ||
          !op.evidence ||
          !op.nodes
        )
          throw Error("Operação visual sem tipo, motivo ou evidência.");
        for (const ids of Object.values(op.nodes) as string[][])
          if (!Array.isArray(ids) || ids.some((id) => !/^v\d+$/.test(id)))
            throw Error("IDs visuais inválidos.");
      }
    return p;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
export async function applyVisualAdaptation(
  d: Document,
  root: Element,
  archive: string,
  page: string,
  view: string,
  plan: VisualAdaptationPlan,
  catalogue: Record<string, any>,
  source: TextBlock[],
  productName: string,
  template?: { document: Document; slots: Record<string, string> },
  /** Project paths of the market's flags, in card order (see marketFlags.ts). */
  flags?: string[],
) {
  if (plan.productName && plan.productName !== productName)
    throw Error("O plano visual pertence a outro produto.");
  const digest = createHash("sha256")
    .update(await readFile(path.join(archive, view, "snapshot.json")))
    .digest("hex");
  if (plan.captures[page + "/" + view] !== digest)
    throw Error("Plano visual desatualizado: " + page + "/" + view);
  const trace: any[] = [];
  const locate = (id: string) =>
    root.querySelector(`[data-visual-node$="-${id}"]`);
  for (const op of mergeFaqOperations(plan.pages[page]?.operations || [], view)) {
    const ids = op.nodes[view] || [];
    if (!ids.length && !op.slot) continue;
    const scopeDoc = op.scope === "template" ? template?.document : d;
    const slot = op.scope === "template" && op.slot && template?.slots[op.slot];
    const target = slot ? template?.document.querySelector(slot) : null;
    const targets =
      op.scope === "template"
        ? [target?.closest(".element-wrapper") || target]
        : ids.map(locate);
    if (targets.some((e) => !e) || !scopeDoc)
      throw Error(
        "Plano visual referencia um elemento ausente: " +
          (op.slot || ids.join(",")),
      );
    const first = targets[0]!;
    if (op.kind === "remove") targets.forEach((e) => e!.remove());
    else if (op.kind === "move") {
      const before = op.before?.[view] && locate(op.before[view]);
      if (!before) throw Error("Destino visual ausente.");
      for (const e of targets) before.before(e!);
    } else if (op.kind === "style") {
      const allowed = new Set([
        "font-size",
        "font-weight",
        "line-height",
        "text-align",
        "padding",
        "margin",
        "border-radius",
        "color",
        "background-color",
      ]);
      for (const target of targets) {
        const e = op.paragraph
          ? target!.closest(".paragraph") || target!
          : target!;
        for (const [key, value] of Object.entries(op.style || {})) {
          if (!allowed.has(key) || /[;{}]|url\(/i.test(value))
            throw Error("Estilo visual inválido.");
          (e as HTMLElement).style.setProperty(key, value);
        }
      }
    } else {
      const component = catalogue[op.component || ""];
      if (!component?.markup?.[view])
        throw Error("Componente da biblioteca ausente: " + op.component);
      const holder = scopeDoc.createElement("div");
      holder.innerHTML = component.markup[view];
      const replacement = holder.firstElementChild!;
      for (const [key, value] of Object.entries(
        component.inheritedStyle?.[view] || {},
      ))
        if (["font-family", "color", "text-align"].includes(key) && typeof value === "string")
          (replacement as HTMLElement).style.setProperty(key, value);
      // One FAQ list holds every question: entries beyond the Library's five
      // repeat its last entry (same classes, so the same styling).
      if (op.component === "faq" && op.sourceFields) faqEntries(replacement, Object.keys(op.sourceFields));
      const reference = op.reference
        ? plan.references[op.reference]
        : undefined;
      if (reference && reference.locale !== plan.locale)
        throw Error("Locale da referência incompatível.");
      const approved = reference?.components[op.component!],
        fields = approved?.fields;
      for (const field of [
        ...replacement.querySelectorAll("[data-component-field]"),
      ]) {
        const key = field.getAttribute("data-component-field")!;
        if (fields && fields[key] !== undefined) {
          const fragment = parseHTML(
            "<html><body>" + fields[key] + "</body></html>",
          ).document;
          fragment
            .querySelectorAll("script,style,iframe,object,embed")
            .forEach((e) => e.remove());
          for (const e of [...fragment.querySelectorAll("*")])
            for (const a of [...e.attributes])
              if (
                /^on|^x-|^v-|^@/i.test(a.name) ||
                a.name.startsWith("data-visual") ||
                a.name === "srcdoc" ||
                /^javascript:/i.test(a.value)
              )
                e.removeAttribute(a.name);
          field.innerHTML = fragment.body.innerHTML;
        } else {
          const binding = op.sourceFields?.[key];
          const ids = typeof binding === "string" ? [binding] : binding || [];
          // An explicit empty binding means the competitor has no content for
          // this slot: hide it instead of showing the Library sample.
          if (Array.isArray(binding) && !binding.length) {
            hideSample(field);
            continue;
          }
          const blocks = ids.map(id => source.find(b => b.id === id));
          if (!blocks.length || blocks.some(block => !block))
            throw Error(
              "Campo visual sem fonte aprovada: " + op.component + "/" + key,
            );
          field.replaceChildren();
          for (const block of blocks as TextBlock[]) {
            const target = blocks.length === 1 ? field : scopeDoc.createElement("p");
            if (block.textNode !== undefined) {
              target.textContent = block.source;
              target.setAttribute("data-funnel-text", block.id);
              target.setAttribute("data-funnel-text-" + block.id, "0");
            } else {
              target.innerHTML = block.source;
              target.setAttribute("data-funnel-block", block.id);
            }
            if (target !== field) field.append(target);
          }
        }
      }
      if (op.sourceFields) hideEmptyGroups(replacement);
      for (const e of [...replacement.querySelectorAll("*")])
        for (const a of [...e.attributes]) {
          if (a.name.startsWith("data-component-text-")) {
            const key = a.name.slice("data-component-text-".length),
              value = fields?.[key];
            if (value === undefined)
              throw Error("Texto de referência ausente: " + key);
            const n = e.childNodes[Number(a.value)];
            if (!n || n.nodeType !== 3)
              throw Error("Nó de referência ausente: " + key);
            n.nodeValue = parseHTML(
              "<html><body>" + value + "</body></html>",
            ).document.body.textContent;
          } else if (a.name.startsWith("data-component-attribute-")) {
            const key = a.name.slice("data-component-attribute-".length),
              value = fields?.[key];
            if (value === undefined)
              throw Error("Atributo de referência ausente: " + key);
            if (
              !["alt", "title", "placeholder", "aria-label"].includes(a.value)
            )
              throw Error("Atributo não autorizado.");
            e.setAttribute(a.value, value);
          }
        }
      let flag = 0;
      for (const image of [
        ...replacement.querySelectorAll("img[data-component-image]"),
      ]) {
        let value =
          approved?.images?.[image.getAttribute("data-component-image")!];
        // Reviewer flags show the country we sell in (NL, BE, NL… for Dutch), not the competitor's.
        if (value && image.hasAttribute("data-component-flag") && flags?.length)
          value = flags[flag++ % flags.length];
        if (value) image.setAttribute("src", "project:" + value);
        // Competitor-bound components never show the Library's sample photos.
        else if (op.sourceFields) hideSample(image);
      }
      for (const alias of op.aliases || []) {
        if (!alias) continue;
        const walker = scopeDoc.createTreeWalker(replacement, 4);
        let n;
        while ((n = walker.nextNode()))
          if (!n.parentElement?.closest("style,script"))
            n.nodeValue = (n.nodeValue || "").split(alias).join(productName);
      }
      // After the sample photos are hidden: a column left with nothing goes.
      if (op.sourceFields) collapseEmptyColumns(replacement);
      if (component.articleFullBleed) {
        const gutter = Number(component.articleFullBleed);
        replacement.setAttribute(
          "style",
          (replacement.getAttribute("style") || "") +
            `;margin-left:-${gutter}px;margin-right:-${gutter}px;width:calc(100% + ${gutter * 2}px)`,
        );
      }
      if (component.pageMaxWidth)
        replacement.setAttribute(
          "style",
          (replacement.getAttribute("style") || "") +
            `;max-width:${Number(component.pageMaxWidth)}px;margin-left:auto;margin-right:auto;width:100%`,
        );
      if (component.viewportWide)
        replacement.setAttribute("style", (replacement.getAttribute("style") || "") +
          ";width:100vw;max-width:none;margin-left:calc(50% - 50vw);margin-right:calc(50% - 50vw)");
      if (op.intoSlot) {
        const selector = template?.slots[op.intoSlot],
          destination = selector
            ? template?.document.querySelector(selector)
            : null;
        if (!destination)
          throw Error("Destino do componente ausente: " + op.intoSlot);
        destination.append(replacement);
      } else first.before(replacement);
      targets.forEach((e) => e!.remove());
      // The competitor's gap to the next block belonged to the nodes we replaced:
      // with more competitor content right after, keep a section gap.
      if (!op.intoSlot && replacement.nextElementSibling && !/margin-bottom/.test(replacement.getAttribute("style") || ""))
        replacement.setAttribute("style", (replacement.getAttribute("style") || "") + ";margin-bottom:48px");
      if (op.component === "faq" && op.sourceFields && !op.intoSlot)
        absorbFaqLeftovers(replacement, source);
    }
    trace.push({
      kind: op.kind,
      nodes: ids,
      component: op.component,
      reason: op.reason,
      evidence: op.evidence,
    });
  }
  return trace;
}

type Operation = VisualAdaptationPlan["pages"][string]["operations"][number];
/** Consecutive FAQ operations (the planner splits 11 questions into 5 + 5 + …)
 *  become one: heading of the first, then every question/answer pair in order. */
export function mergeFaqOperations(operations: Operation[], view: string) {
  const out: Operation[] = [];
  for (const op of operations) {
    const prev = out[out.length - 1];
    if (
      prev && prev.kind === "replace" && op.kind === "replace" &&
      prev.component === "faq" && op.component === "faq" &&
      prev.sourceFields && op.sourceFields && !prev.intoSlot && !op.intoSlot &&
      prev.scope !== "template" && op.scope !== "template"
    ) {
      const pairs = (fields: NonNullable<Operation["sourceFields"]>) =>
        Object.keys(fields)
          .filter((k) => /^f\d+$/.test(k) && Number(k.slice(1)) >= 2)
          .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
          .map((k) => fields[k])
          .filter((v) => (Array.isArray(v) ? v.length : Boolean(v)));
      const all = [...pairs(prev.sourceFields), ...pairs(op.sourceFields)];
      const sourceFields: NonNullable<Operation["sourceFields"]> = { f1: prev.sourceFields.f1 ?? [] };
      all.forEach((v, i) => (sourceFields["f" + (i + 2)] = v));
      const nodes = { ...prev.nodes };
      for (const v of new Set([...Object.keys(prev.nodes), ...Object.keys(op.nodes)]))
        nodes[v] = [...(prev.nodes[v] || []), ...(op.nodes[v] || [])];
      out[out.length - 1] = { ...prev, nodes, sourceFields, evidence: prev.evidence + " + " + op.evidence };
    } else out.push(op);
  }
  return out;
}
/** Adds FAQ entries (copies of the last one) until every field f2…fN exists. */
function faqEntries(component: Element, keys: string[]) {
  const max = Math.max(...keys.filter((k) => /^f\d+$/.test(k)).map((k) => Number(k.slice(1))));
  const entries = () => [...component.querySelectorAll(".faq-wrapper")].map((e) => e.closest(".element-wrapper") || e);
  let last = entries().at(-1);
  if (!last) return;
  let next = Math.max(...[...component.querySelectorAll("[data-component-field]")].map((e) => Number(e.getAttribute("data-component-field")!.slice(1)))) + 1;
  while (next < max) {
    const copy = last.cloneNode(true) as Element;
    const fields = [...copy.querySelectorAll("[data-component-field]")];
    if (fields.length !== 2) return;
    fields[0].setAttribute("data-component-field", "f" + next);
    fields[1].setAttribute("data-component-field", "f" + (next + 1));
    last.after(copy);
    last = copy;
    next += 2;
  }
}
/** A competitor question left right after the planned FAQ (the planner had no
 *  slot for it) joins our list instead of showing in the competitor's style. */
function absorbFaqLeftovers(component: Element, source: TextBlock[]) {
  const known = new Set(source.map((b) => b.id));
  for (let next = component.nextElementSibling; next; ) {
    const item = next;
    next = next.nextElementSibling;
    if (!(item.matches("details,[class*=faq i],[class*=accordion i]") || item.querySelector("details,summary,[class*=faq i],[class*=accordion i]"))) break;
    const ids = [...item.querySelectorAll("[data-funnel-block]")]
      .map((e) => e.getAttribute("data-funnel-block")!)
      .filter((id, i, all) => known.has(id) && all.indexOf(id) === i);
    if (ids.length < 2) break;
    const entries = [...component.querySelectorAll(".faq-wrapper")].map((e) => e.closest(".element-wrapper") || e);
    const model = entries.at(-1);
    if (!model) break;
    const copy = model.cloneNode(true) as Element;
    const fields = [...copy.querySelectorAll("[data-component-field]")];
    if (fields.length !== 2) break;
    const fill = (field: Element, blockIds: string[]) => {
      field.replaceChildren();
      for (const id of blockIds) {
        const block = source.find((b) => b.id === id)!;
        const target = blockIds.length === 1 ? field : field.ownerDocument.createElement("p");
        target.innerHTML = block.source;
        target.setAttribute("data-funnel-block", block.id);
        if (target !== field) field.append(target);
      }
    };
    fill(fields[0], [ids[0]]);
    fill(fields[1], ids.slice(1));
    model.after(copy);
    item.remove();
  }
}

/** A column whose fields and images are all hidden (no competitor image for
 *  an image + text component) would leave an empty half: hide it and let the
 *  other column take the row, centred at a readable width. */
function collapseEmptyColumns(root: Element) {
  const hidden = (e: Element) => Boolean(e.closest("[data-hidden-template-sample]"));
  const parts = (e: Element) => [...e.querySelectorAll("[data-component-field],img[data-component-image]")];
  for (const row of [...root.querySelectorAll(".container")]) {
    const boxes = [...row.children].filter((b) => b.classList.contains("container-box"));
    if (boxes.length < 2) continue;
    const empty = boxes.filter((b) => parts(b).length && parts(b).every(hidden));
    if (!empty.length || empty.length === boxes.length) continue;
    for (const b of empty) {
      (b as HTMLElement).style.setProperty("display", "none", "important");
      b.setAttribute("data-hidden-template-sample", "true");
    }
    const kept = boxes.filter((b) => !empty.includes(b));
    if (kept.length === 1)
      for (const text of [...kept[0].querySelectorAll("h1,h2,h3,h4,p,.headline-inner,.paragraph-inner")])
        (text as HTMLElement).style.setProperty("text-align", "center", "important");
    for (const b of kept)
      b.setAttribute(
        "style",
        (b.getAttribute("style") || "") +
          (kept.length === 1 ? ";flex:1 1 100% !important;width:100% !important;max-width:820px !important;margin-left:auto !important;margin-right:auto !important;text-align:center" : ""),
      );
  }
}

function hideSample(e: Element) {
  const closest = e.closest(".element-wrapper");
  // A wrapper shared with other fields (stars + title + subtitle) stays visible.
  const shared = closest && closest.querySelectorAll("[data-component-field],img[data-component-image]").length > 1;
  const wrapper = (shared ? e : closest || e) as HTMLElement;
  wrapper.style.display = "none";
  wrapper.setAttribute("data-hidden-template-sample", "true");
}

/** A card or row whose every field and image is hidden would show only its
 *  frame and icon (e.g. a 4th ingredient card for a 3-ingredient competitor). */
function hideEmptyGroups(root: Element) {
  const hidden = (e: Element) => Boolean(e.closest("[data-hidden-template-sample]"));
  const parts = (e: Element) => [...e.querySelectorAll("[data-component-field],img[data-component-image]")];
  for (const part of parts(root).filter(hidden)) {
    let group: Element = part;
    while (group.parentElement && group.parentElement !== root && parts(group.parentElement).every(hidden))
      group = group.parentElement;
    if (group !== part && !group.hasAttribute("data-hidden-template-sample")) {
      (group as HTMLElement).style.display = "none";
      group.setAttribute("data-hidden-template-sample", "true");
    }
  }
}
