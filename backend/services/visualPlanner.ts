import { readFile, writeFile, mkdir, readdir, access, rename } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { parseHTML } from "linkedom";
import sharp from "sharp";
import type { ComposedPage, TemplateSet } from "./templateComposition.js";
import type { PageCapture } from "./funnelCapture.js";
import type { AdaptationOperation, VisualAdaptationPlan } from "./visualAdaptationPlan.js";
import type { codexTask as CodexTask } from "./codexTask.js";
import { readFunnelRules } from "./funnelRules.js";

/** AI step that puts competitor sections into our Library components (reviews,
 *  FAQ, comparison table, image/title/text/button features…). On by default
 *  since 2026-12-16 (user: copy the competitor, but in our template wherever we
 *  have the component); VISUAL_PLANNER=0 turns it off. */
export const plannerEnabled = () => process.env.VISUAL_PLANNER !== "0";
/** Pages the planner adapts. Sales Page only by default: on the advertorial the
 *  narrative components flattened lists, paragraph spacing and comment rows
 *  (irritation-cream, 2026-12-15), while the code composition already keeps the
 *  competitor article inside our shell. VISUAL_PLANNER_PAGES=content,advertorial opts in. */
export const plannerPages = () =>
  (process.env.VISUAL_PLANNER_PAGES || "content").split(",").map((p) => p.trim()).filter((p): p is PlannerPage => (PAGES as readonly string[]).includes(p));

const PAGES = ["advertorial", "content"] as const;
type PlannerPage = (typeof PAGES)[number];
/** Slots the composer fills by code. Feature cards are code-managed only when
 *  the code actually filled them from native competitor sections; otherwise
 *  (e.g. a competitor page in one custom-HTML block) the planner may use them. */
const CODE_MANAGED = new Set(["hero-comment", "reviews"]);
const FEATURES = ["feature-1", "feature-2", "feature-3", "feature-4"];
const MAX_BLOCKS = 20;

export interface Candidate {
  id: string;
  nodes: { desktop: string; mobile: string };
  blocks: { id: string; role: string; text: string; repeated?: boolean }[];
  images: { id: string; file: string; size?: string }[];
  rect?: { x: number; y: number; width: number; height: number };
}

const plain = (s: string) =>
  s.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim();
const nodeId = (e: Element | null | undefined) =>
  e?.getAttribute("data-visual-node")?.match(/-(v\d+)$/)?.[1];
const blockIds = (e: Element) => {
  const ids = new Set<string>();
  for (const x of [e, ...e.querySelectorAll("[data-funnel-block],[data-funnel-text]")]) {
    if (x.closest("[data-hidden-template-sample]")) continue;
    const b = x.getAttribute("data-funnel-block");
    if (b) ids.add(b);
    for (const t of (x.getAttribute("data-funnel-text") || "").split(/\s+/)) if (t) ids.add(t);
  }
  return ids;
};
const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

function imageFile(img: Element, composed: PageCapture) {
  const assets = composed.localAssets || {};
  const ref = composed.media.find((m) => m.id === img.getAttribute("data-funnel-media"));
  const src = ref?.url || img.getAttribute("src") || "";
  if (src.startsWith("project:")) return src.slice("project:".length);
  const key = src.match(/\/translation\/assets\/([a-f0-9]+)/)?.[1];
  return key ? assets[key] : undefined;
}

/** Competitor sections still rendered with the competitor's own markup,
 *  matched between the desktop and mobile layouts through their text blocks. */
export function adaptationCandidates(composed: PageCapture, source: PageCapture): Candidate[] {
  const d = parseHTML(composed.html).document;
  const scope = (view: string) =>
    d.querySelector(`[data-visual-layout="${view}"] [data-composition-scope]`);
  const desktop = scope("desktop"), mobile = scope("mobile");
  if (!desktop || !mobile) return [];
  const text = new Map(source.blocks.map((b) => [b.id, b]));
  const found: Element[] = [];
  const visit = (e: Element) => {
    if (e.closest("[data-hidden-template-sample],[data-library-instance]")) return;
    const ids = blockIds(e);
    const hasImage = e.tagName === "IMG" || Boolean(e.querySelector("img"));
    if (!ids.size && !hasImage) return;
    if (ids.size <= MAX_BLOCKS && nodeId(e) && e !== desktop) return void found.push(e);
    const children = [...e.children].filter((c) => blockIds(c).size || c.tagName === "IMG" || c.querySelector("img"));
    if (!children.length) {
      if (nodeId(e)) found.push(e);
      return;
    }
    children.forEach(visit);
  };
  visit(desktop);
  const result: Candidate[] = [];
  for (const [index, e] of found.entries()) {
    let ids = blockIds(e);
    let match: Element | null = null;
    // Same archive node in the mobile layout, when it holds the same blocks.
    const twinNode = mobile.querySelector(`[data-visual-node$="-${nodeId(e)}"]`);
    const twinIds = twinNode ? blockIds(twinNode) : new Set<string>();
    const shared = new Set([...ids].filter((id) => twinIds.has(id)));
    if (twinNode && sameSet(twinIds, ids)) match = twinNode;
    // Same node whose views differ only by blocks one of them does not show
    // (a desktop-only button; a desktop table vs mobile cards). Only the blocks
    // both views hold are offered, so a binding never misses in one view
    // (safe-scissor sales page, 2026-12-16).
    else if (twinNode && shared.size && shared.size * 2 >= Math.max(ids.size, twinIds.size)) {
      match = twinNode;
      ids = shared;
    }
    else if (ids.size) {
      // Repeated CTA texts share a block id across sections: anchor on the
      // blocks that occur only once in the page.
      const unique = [...ids].filter(
        (id) => desktop.querySelectorAll(`[data-funnel-block="${id}"],[data-funnel-text~="${id}"]`).length === 1,
      );
      const marks: Element[] = [...mobile.querySelectorAll("[data-funnel-block],[data-funnel-text]")].filter((m: Element) =>
        [...blockIds(m)].some((id) => unique.includes(id)),
      );
      if (marks.length) {
        // Lowest common ancestor, then the outermost wrapper with exactly the same blocks.
        let lca: Element | null = marks[0];
        while (lca && !marks.every((m) => lca!.contains(m))) lca = lca.parentElement;
        while (lca && lca.parentElement && lca.parentElement !== mobile && sameSet(blockIds(lca.parentElement), ids))
          lca = lca.parentElement;
        if (lca && sameSet(blockIds(lca), ids)) match = lca;
        else if (lca && lca !== mobile) {
          // Different markup per view (desktop <table>, mobile cards) holding
          // mostly the same texts: pair them on the blocks they share.
          const other = blockIds(lca);
          const common = new Set([...ids].filter((id) => other.has(id)));
          if (common.size >= 3 && common.size * 2 >= Math.max(ids.size, other.size)) {
            match = lca;
            ids = common;
          }
        }
        while (match && !nodeId(match)) match = match.parentElement;
      }
    } else {
      const img = e.tagName === "IMG" ? e : e.querySelector("img");
      const file = img && imageFile(img, composed);
      const twin = file ? [...mobile.querySelectorAll("img")].find((i) => imageFile(i, composed) === file) : null;
      match = (twin?.closest(".element-wrapper[data-visual-node]") as Element) || twin || null;
    }
    const desktopId = nodeId(e), mobileId = nodeId(match);
    if (!desktopId || !mobileId) continue;
    result.push({
      id: "s" + (index + 1),
      nodes: { desktop: desktopId, mobile: mobileId },
      blocks: [...ids].map((id) => ({
        id,
        role: text.get(id)?.role || "body",
        text: plain(text.get(id)?.source || "").slice(0, 220),
        // Identical text used in several places (CTA labels, comment actions).
        ...(desktop.querySelectorAll(`[data-funnel-block="${id}"],[data-funnel-text~="${id}"]`).length > 1 ? { repeated: true } : {}),
      })),
      images: [...(e.tagName === "IMG" ? [e] : e.querySelectorAll("img"))]
        .map((img, i) => ({ id: `s${index + 1}-img${i + 1}`, file: imageFile(img, composed) || "" }))
        .filter((img) => img.file)
        .slice(0, 24),
    });
  }
  return result;
}

export interface Lesson { page?: string; text: string }

/** Where approved products leave what they taught (state, not curated seeds). */
export const learnedExamplesDir = (root: string) => path.join(root, "data/learning/adaptation-examples");

/** Condense an approved visual-adaptation.json (plus review lessons) into an
 *  example the planner reads for the next products: which component each
 *  competitor region became and what each field held. Code only, no AI. */
export function learnAdaptationExample(plan: any, lessons: Lesson[] = []) {
  const plain = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&#160;|&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const components: Record<string, { fields: Record<string, string>; images: string[] }> = {};
  for (const ref of Object.values(plan.references || {}) as any[])
    for (const [name, value] of Object.entries(ref.components || {}) as any[])
      components[name] = {
        fields: Object.fromEntries(Object.entries(value.fields || {}).map(([k, v]) => [k, plain(String(v)).slice(0, 110)])),
        images: Object.keys(value.images || {}),
      };
  const ops = Object.entries(plan.pages || {}).flatMap(([page, p]: any) => (p.operations || []).map((o: any) => ({ page, o })));
  const operations = ops.map(({ page, o }) => ({ page, kind: o.kind, component: o.component || "", regions: (o.nodes?.desktop || []).length, reason: o.reason }));
  const sourceBound = ops.filter(({ o }) => o.sourceFields).map(({ o }) => o.component);
  return {
    product: plan.productName,
    locale: plan.locale,
    operations,
    components,
    ...(sourceBound.length ? { sourceBound } : {}),
    lessons: lessons.filter((l) => l && typeof l.text === "string" && l.text.trim()),
  };
}

/** On approval: keep what this product taught. Reads funil/visual-adaptation.json
 *  and the optional funil/lessons.json ([{page?, text}]) written during review.
 *  One file per project, replaced on each approval. Returns the file or null. */
export async function recordApprovedAdaptation(root: string, projectPath: string) {
  const funil = path.join(projectPath, "funil");
  const plan = await readFile(path.join(funil, "visual-adaptation.json"), "utf8").then(JSON.parse, () => null);
  const lessons: Lesson[] = await readFile(path.join(funil, "lessons.json"), "utf8").then(JSON.parse, () => []);
  if (!plan && !lessons.length) return null;
  const example = learnAdaptationExample(plan || { pages: {} }, Array.isArray(lessons) ? lessons : []);
  example.product ||= path.basename(projectPath);
  const dir = learnedExamplesDir(root);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, path.basename(projectPath) + ".json");
  await writeFile(file, JSON.stringify(example, null, 2) + "\n");
  return file;
}

/** Library components the planner may use, with each field's role learned
 *  from approved plans of earlier products. */
export async function plannerCatalogue(root: string, templates: TemplateSet, page: PlannerPage, codeFilledFeatures = FEATURES.length) {
  const codeManaged = new Set([...CODE_MANAGED, ...FEATURES.slice(0, codeFilledFeatures)]);
  const catalogue = templates.visual?.[page]?.components?.adaptationCatalogue || {};
  const learned: Record<string, Record<string, string>> = {};
  const examples: unknown[] = [];
  // Curated seeds first, then examples learned automatically on approval.
  const files: string[] = [];
  for (const dir of [path.join(root, "agents/references/adaptation-examples"), learnedExamplesDir(root)])
    for (const file of (await readdir(dir).catch(() => [] as string[])).sort())
      if (file.endsWith(".json")) files.push(path.join(dir, file));
  for (const file of files) {
    const example = JSON.parse(await readFile(file, "utf8"));
    examples.push({
      product: example.product,
      operations: example.operations.filter((o: any) => o.page === page),
      lessons: (example.lessons || []).filter((l: any) => !l.page || l.page === page).map((l: any) => l.text),
    });
    for (const [name, value] of Object.entries(example.components || {}) as any[])
      if (Object.keys(value.fields || {}).length) learned[name] ||= value.fields;
  }
  const components = [];
  for (const [name, component] of Object.entries(catalogue) as [string, any][]) {
    if (codeManaged.has(name) || !component?.markup?.desktop) continue;
    const d = parseHTML("<html><body>" + component.markup.desktop + "</body></html>").document;
    // Fields that need approved reference text cannot be filled from the competitor.
    if ([...d.querySelectorAll("*")].some((e) => [...e.attributes].some((a) => a.name.startsWith("data-component-text-"))))
      continue;
    // alt/placeholder attributes keep the Library's own value (not planner input).
    const attributes: Record<string, string> = {};
    for (const e of [...d.querySelectorAll("*")])
      for (const at of [...e.attributes])
        if (at.name.startsWith("data-component-attribute-"))
          attributes[at.name.slice("data-component-attribute-".length)] = e.getAttribute(at.value) || "";
    components.push({
      name,
      attributes,
      fields: [...d.querySelectorAll("[data-component-field]")].map((e) => ({
        field: e.getAttribute("data-component-field")!,
        tag: e.tagName.toLowerCase(),
        learned: learned[name]?.[e.getAttribute("data-component-field")!] || "",
      })),
      // Size and neighbouring field tell the planner what a slot is for
      // (card photo, 22px avatar/flag, thin badge strip).
      images: [...d.querySelectorAll("img[data-component-image]")].map((e) => ({
        image: e.getAttribute("data-component-image")!,
        size: `${e.getAttribute("width") || "?"}x${e.getAttribute("height") || "?"}`,
        nextTo: e.closest(".container-box")?.querySelector("[data-component-field]")?.getAttribute("data-component-field") || "",
      })),
    });
  }
  return { components, examples };
}

const sha256File = async (file: string) =>
  createHash("sha256").update(await readFile(file)).digest("hex");

interface RawOperation {
  kind: "replace" | "remove" | "move";
  sections: string[];
  component: string;
  before: string;
  fields: { field: string; blocks: string[] }[];
  images: { image: string; source: string }[];
  dropped: { block: string; reason: string }[];
  reason: string;
  evidence: string;
}

/** Turn the planner's answer into the existing visual-adaptation.json schema.
 *  Anything inconsistent rejects the whole page plan: no partial guesses. */
export async function convertPlannerOperations(
  project: string,
  page: PlannerPage,
  raw: RawOperation[],
  candidates: Candidate[],
  catalogue: Awaited<ReturnType<typeof plannerCatalogue>>["components"],
  sourceUrl: string,
  locale: string,
) {
  const operations: AdaptationOperation[] = [];
  const references: VisualAdaptationPlan["references"] = {};
  const usedSections = new Set<string>(), usedBlocks = new Set<string>(), usedImages = new Set<string>();
  for (const [index, op] of raw.entries()) {
    const where = `${page} · operação ${index + 1}`;
    if (!op.reason.trim() || !op.evidence.trim()) throw Error(`${where}: sem motivo ou evidência.`);
    const sections = op.sections.map((id) => candidates.find((c) => c.id === id));
    if (!sections.length || sections.some((s) => !s)) throw Error(`${where}: secção desconhecida.`);
    for (const s of sections as Candidate[]) {
      if (usedSections.has(s.id)) throw Error(`${where}: secção ${s.id} usada duas vezes.`);
      usedSections.add(s.id);
    }
    const nodes = {
      desktop: (sections as Candidate[]).map((s) => s.nodes.desktop),
      mobile: (sections as Candidate[]).map((s) => s.nodes.mobile),
    };
    const base = { nodes, reason: op.reason.trim(), evidence: op.evidence.trim() };
    if (op.kind === "remove") {
      operations.push({ kind: "remove", ...base });
      continue;
    }
    if (op.kind === "move") {
      const before = candidates.find((c) => c.id === op.before);
      if (!before) throw Error(`${where}: destino do move desconhecido.`);
      operations.push({ kind: "move", ...base, before: { desktop: before.nodes.desktop, mobile: before.nodes.mobile } });
      continue;
    }
    const component = catalogue.find((c) => c.name === op.component);
    if (!component) throw Error(`${where}: componente não permitido: ${op.component}`);
    const available = new Set((sections as Candidate[]).flatMap((s) => s.blocks.map((b) => b.id)));
    const sourceFields: Record<string, string[]> = {};
    for (const field of component.fields) {
      const binding = op.fields.find((f) => f.field === field.field)?.blocks || [];
      for (const block of binding) {
        if (!available.has(block)) throw Error(`${where}: bloco ${block} fora das secções substituídas.`);
        const repeated = (sections as Candidate[]).some((x) => x.blocks.some((y) => y.id === block && y.repeated));
        if (usedBlocks.has(block) && !repeated) throw Error(`${where}: bloco ${block} usado duas vezes.`);
        usedBlocks.add(block);
      }
      sourceFields[field.field] = binding;
    }
    if (op.fields.some((f) => !component.fields.some((x) => x.field === f.field)))
      throw Error(`${where}: campo inexistente no componente ${component.name}.`);
    const dropped = new Set(op.dropped.map((d) => d.block));
    const lost = [...available].filter((b) => !usedBlocks.has(b) && !dropped.has(b));
    if (lost.length) throw Error(`${where}: blocos sem destino nem justificação: ${lost.join(", ")}`);
    if (!component.fields.some((f) => sourceFields[f.field].length))
      throw Error(`${where}: componente sem nenhum campo preenchido.`);
    const images: Record<string, string> = {};
    for (const binding of op.images) {
      if (!component.images.some((i) => i.image === binding.image)) throw Error(`${where}: imagem ${binding.image} inexistente.`);
      const file = (sections as Candidate[]).flatMap((s) => s.images).find((i) => i.id === binding.source)?.file;
      if (!file) throw Error(`${where}: imagem de origem desconhecida: ${binding.source}`);
      if (usedImages.has(binding.source)) throw Error(`${where}: imagem ${binding.source} usada duas vezes.`);
      await access(path.resolve(project, file));
      usedImages.add(binding.source);
      images[binding.image] = file;
    }
    const reference = `planner-${page}-${index + 1}`;
    references[reference] = { url: sourceUrl, locale, components: { [component.name]: { fields: { ...component.attributes }, images } } };
    const droppedNote = op.dropped.length
      ? ` Omitidos: ${op.dropped.map((d) => `${d.block} (${d.reason})`).join("; ")}.`
      : "";
    operations.push({ kind: "replace", ...base, reason: base.reason + droppedNote, component: component.name, reference, sourceFields });
  }
  return { operations, references };
}

async function sectionImages(dir: string, archive: string, candidates: Candidate[], page: string) {
  const files: string[] = [];
  const shot = path.join(archive, "desktop", "original.png");
  try {
    const snapshot = JSON.parse(await readFile(path.join(archive, "desktop", "snapshot.json"), "utf8"));
    const meta = await sharp(shot).metadata();
    const viewport = snapshot.viewport?.width || 1440;
    const scale = (meta.width || viewport) / viewport;
    const overview = path.join(dir, `${page}-overview.jpg`);
    await sharp(shot).resize({ width: 420 }).jpeg({ quality: 70 }).toFile(overview);
    files.push(overview);
    const rects = new Map<string, any>(snapshot.nodes.map((n: any) => [n.id, n.rect]));
    for (const c of candidates.slice(0, 14)) {
      const r = rects.get(c.nodes.desktop);
      if (!r || r.width < 50 || r.height < 30) continue;
      const left = Math.max(0, Math.round(r.x * scale)), top = Math.max(0, Math.round(r.y * scale));
      const width = Math.min(Math.round(r.width * scale), (meta.width || 0) - left);
      const height = Math.min(Math.round(Math.min(r.height, 2400) * scale), (meta.height || 0) - top);
      if (width < 20 || height < 20) continue;
      const file = path.join(dir, `${page}-${c.id}.jpg`);
      await sharp(shot).extract({ left, top, width, height }).resize({ width: 640, withoutEnlargement: true }).jpeg({ quality: 70 }).toFile(file);
      files.push(file);
    }
  } catch {
    // Screenshots are optional evidence; the structure alone is enough to plan.
  }
  return files;
}

export interface PlannerContext {
  project: string;
  inputs: { locale: string };
  captured: { competitor: number; page: string; capture: PageCapture }[];
  pages: ComposedPage[];
  compositionProduct: { productName: string; sourceBrand?: string };
  visualComposition: boolean;
  visualAdaptation: unknown;
}

/** Generate funil/visual-adaptation.json for a product that has none.
 *  Never overwrites a plan; an invalid answer is kept aside for review. */
export async function ensureVisualAdaptationPlan(
  root: string,
  id: string,
  ctx: PlannerContext,
  templates: TemplateSet,
  task: typeof CodexTask,
  validate: () => Promise<unknown>,
) {
  const target = path.join(ctx.project, "funil", "visual-adaptation.json");
  if (!ctx.visualComposition || ctx.visualAdaptation) return { status: "skipped" as const, reason: "plano existente ou percurso legado" };
  if (await access(target).then(() => true, () => false)) return { status: "skipped" as const, reason: "plano existente" };
  const workDir = path.join(root, "tmp/product-media-jobs", id, "visual-planner");
  await mkdir(workDir, { recursive: true });
  const [template, schema] = [
    await readFile(path.join(root, "agents/prompts/04-visual-adaptation-plan.md"), "utf8"),
    path.join(root, "agents/references/visual-adaptation-planner.schema.json"),
  ];
  const plan: VisualAdaptationPlan = {
    version: 1,
    locale: ctx.inputs.locale,
    productName: ctx.compositionProduct.productName,
    captures: {},
    pages: {},
    references: {},
  };
  const audit: Record<string, unknown> = {};
  let rules: string | undefined;
  // The composer checks the capture digest of every page, planned or not.
  for (const page of PAGES) {
    const archive = ctx.captured.find((c) => c.page === page)?.capture.visualArchive;
    if (!archive) continue;
    plan.pages[page] = { operations: [] };
    for (const view of ["desktop", "mobile"])
      plan.captures[`${page}/${view}`] = await sha256File(path.join(archive, view, "snapshot.json"));
  }
  for (const page of plannerPages()) {
    const source = ctx.captured.find((c) => c.page === page)?.capture;
    const composed = ctx.pages.find((c) => c.page === page)?.capture;
    if (!source?.visualArchive || !composed) continue;
    const candidates = adaptationCandidates(composed, source);
    const filled = (composed as any).visualContext?.desktop?.mappedFeatures?.length ?? FEATURES.length;
    const { components, examples } = await plannerCatalogue(root, templates, page, page === "content" ? filled : FEATURES.length);
    if (!candidates.length || !components.length) {
      plan.pages[page] = { operations: [] };
      continue;
    }
    for (const image of candidates.flatMap((c) => c.images)) {
      const meta = await sharp(path.resolve(ctx.project, image.file), { animated: false }).metadata().catch(() => null);
      if (meta?.width) image.size = `${meta.width}x${meta.height}`;
    }
    const data = {
      sections: candidates.map(({ rect, ...c }) => c),
      components: components.map(({ attributes, ...c }) => c),
      examples,
    };
    const values: Record<string, string> = {
      PAGE: page === "content" ? "Sales Page" : "Advertorial",
      LOCALE: ctx.inputs.locale,
      PRODUCT: ctx.compositionProduct.productName,
      SOURCE_BRAND: ctx.compositionProduct.sourceBrand || "desconhecida",
      DATA: JSON.stringify(data),
      FUNNEL_RULES: rules ??= await readFunnelRules(root, "composition"),
    };
    const prompt = template.replace(/\{\{([A-Z_]+)\}\}/g, (_m, k) => values[k] ?? "");
    const images = await sectionImages(workDir, source.visualArchive, candidates, page);
    const response = await task(prompt, workDir, schema, false, () => {}, images);
    const raw = response.result as { operations: RawOperation[]; notes: string[] };
    audit[page] = { candidates: candidates.length, components: components.map((c) => c.name), images: images.length, raw, usage: response.usage };
    await writeFile(path.join(workDir, `${page}-answer.json`), JSON.stringify(raw, null, 2));
    try {
      const converted = await convertPlannerOperations(
        ctx.project, page, raw.operations || [], candidates, components, source.url, ctx.inputs.locale,
      );
      plan.pages[page] = { operations: converted.operations };
      Object.assign(plan.references, converted.references);
    } catch (error) {
      (audit[page] as any).rejected = (error as Error).message;
      plan.pages[page] = { operations: [] };
    }
  }
  const auditFile = path.join(ctx.project, "funil", "visual-adaptation.planner.json");
  const operations = Object.values(plan.pages).reduce((n, p) => n + p.operations.length, 0);
  if (!operations) {
    await writeFile(auditFile, JSON.stringify({ status: "empty", audit }, null, 2));
    return { status: "empty" as const, audit };
  }
  // Dry run: the real composition must accept the plan before it is kept.
  await writeFile(target, JSON.stringify(plan, null, 2) + "\n", { flag: "wx" });
  try {
    await validate();
  } catch (error) {
    await rename(target, path.join(ctx.project, "funil", "visual-adaptation.rejected.json"));
    await writeFile(auditFile, JSON.stringify({ status: "rejected", error: (error as Error).message, audit }, null, 2));
    return { status: "rejected" as const, error: (error as Error).message, audit };
  }
  await writeFile(auditFile, JSON.stringify({ status: "accepted", operations, audit }, null, 2));
  return { status: "accepted" as const, operations, audit };
}
