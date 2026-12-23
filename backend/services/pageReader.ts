import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseHTML } from "linkedom";
import sharp from "sharp";
import { atomicWrite } from "./atomicWrite.js";
import { readFunnelRules } from "./funnelRules.js";
import { annotateEditorial, materializeVisualArchive } from "./visualComposition.js";
import { DROPPED_ROLES, KEPT_ROLES, isDropped, mergeItems, readItems, type MapSection, type PageItem, type PageMap, type PageMapFile, type SectionRole } from "./pageMap.js";
import type { CapturedPage } from "./funnelCapture.js";
import type { TriageTask } from "./mediaTriage.js";
import type { TokenUsage } from "./codexTask.js";

type Item = PageItem & { view: "both" | "desktop" | "mobile" };
const FILE = "funil/page-map.json";
const ATTEMPTS = 2;
const digits = (s: string) => s.replace(/\D/g, "");

export async function snapshotDigest(archive: string) {
  const hash = createHash("sha256");
  for (const view of ["desktop", "mobile"]) hash.update(await readFile(path.join(archive, view, "snapshot.json")));
  return hash.digest("hex");
}
export async function readPageMaps(project: string): Promise<PageMapFile | null> {
  try {
    const file = JSON.parse(await readFile(path.join(project, FILE), "utf8"));
    if (file.version !== 1 || !file.pages || !Array.isArray(file.people)) throw Error("Mapa das páginas inválido.");
    return file;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
export const writePageMaps = (project: string, maps: PageMapFile) => atomicWrite(path.join(project, FILE), JSON.stringify(maps, null, 1) + "\n");

/** Items of a captured page, from both viewports. No AI. */
export async function pageItems(source: CapturedPage, project: string, id: string): Promise<Item[]> {
  const views = [];
  for (const view of ["desktop", "mobile"]) {
    const bundle = await materializeVisualArchive(source.capture.visualArchive!, view, project, id);
    const d = parseHTML(bundle.html).document;
    annotateEditorial(d.body, source.capture, view);
    views.push(readItems(d.body, bundle.snapshot));
  }
  return mergeItems(views[0], views[1]);
}
const line = (item: Item, i: number) =>
  [i + 1, item.kind, [item.rect.x, item.rect.y, item.rect.width, item.rect.height].map(Math.round).join(","), item.size,
    (item.button ? "B" : "") + (item.hidden ? "H" : "") + (item.view === "desktop" ? "D" : item.view === "mobile" ? "M" : "") || "-",
    item.text.length > 260 ? item.text.slice(0, 200) + " … " + item.text.slice(-40) : item.text].join(" | ");

/** Screenshots cut into columns: mobile with the item numbers, desktop as an overview. */
export async function pageSheets(source: CapturedPage, items: Item[], project: string, id: string, directory: string) {
  const files: string[] = [];
  const archive = source.capture.visualArchive!;
  for (const view of ["mobile", "desktop"]) {
    const shot = path.join(archive, view, "original.png");
    const meta = await sharp(shot, { limitInputPixels: false }).metadata().catch(() => null);
    if (!meta?.width || !meta.height) continue;
    const bundle = await materializeVisualArchive(archive, view, project, id);
    const width = view === "mobile" ? 390 : 480, scale = width / meta.width, height = Math.round(meta.height * scale);
    const toPage = width / (bundle.snapshot.width || (view === "mobile" ? 390 : 1440));
    const resized = await sharp(shot, { limitInputPixels: false }).resize(width, height, { fit: "fill" }).flatten({ background: "#ffffff" }).removeAlpha().raw().toBuffer();
    const labels: { x: number; y: number; n: number }[] = [];
    if (view === "mobile") {
      const d = parseHTML(bundle.html).document;
      annotateEditorial(d.body, source.capture, view);
      const number = new Map(items.map((x, i) => [x.key, i + 1]));
      for (const { item } of readItems(d.body, bundle.snapshot)) {
        const n = number.get(item.key);
        if (n && !item.hidden) labels.push({ x: Math.max(0, item.rect.x * toPage), y: item.rect.y * toPage, n });
      }
    }
    const COLUMN = 1600, PER = view === "mobile" ? 5 : 4, columns = Math.min(40, Math.ceil(height / COLUMN));
    for (let start = 0; start < columns; start += PER) {
      const count = Math.min(PER, columns - start);
      const layers = await Promise.all(Array.from({ length: count }, async (_, k) => {
        const top = (start + k) * COLUMN, h = Math.min(COLUMN, height - top);
        const marks = labels.filter((l) => l.y >= top && l.y < top + h).map((l) => {
          const w = 8 + 9 * String(l.n).length, x = Math.min(width - w, l.x), y = Math.min(h - 16, l.y - top);
          return `<rect x="${x}" y="${y}" width="${w}" height="16" fill="#ffe600" stroke="#000"/><text x="${x + 4}" y="${y + 13}" font-family="Arial" font-size="14" font-weight="bold">${l.n}</text>`;
        });
        const piece = sharp(resized, { raw: { width, height, channels: 3 }, limitInputPixels: false }).extract({ left: 0, top, width, height: h });
        const image = await piece.png().toBuffer();
        return { input: await sharp(image).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${h}">${marks.join("")}</svg>`), left: 0, top: 0 }]).png().toBuffer(), left: k * (width + 14), top: 0 };
      }));
      const file = path.join(directory, `${source.page}-${view}-${files.length + 1}.jpg`);
      await sharp({ create: { width: count * (width + 14), height: Math.min(COLUMN, height), channels: 3, background: "#ff00ff" } }).composite(layers).jpeg({ quality: 78 }).toFile(file);
      files.push(file);
    }
  }
  return files;
}

/** Turns the agent's answer for one page into a map, or lists everything wrong with it. */
export function validatePageMap(raw: any, items: Pick<Item, "key" | "kind" | "text" | "hidden" | "rect">[], page: "advertorial" | "content", digest: string): { map: PageMap; errors: string[] } {
  const errors: string[] = [], total = items.length;
  const int = (v: unknown) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= total ? (v as number) : 0);
  const ints = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(int).filter(Boolean))] : []);
  const say = (n: number) => `${n} ("${items[n - 1]?.text.slice(0, 60)}")`;
  const text = (n: number) => (items[n - 1]?.kind === "text" ? n : 0);
  const visual = (n: number) => (n && items[n - 1].kind !== "text" ? n : 0);
  const owner = new Array<number>(total + 1).fill(-1);
  const roles = new Set<string>([...DROPPED_ROLES, ...KEPT_ROLES]);
  const rawSections = (Array.isArray(raw?.sections) ? raw.sections : []).filter((s: any) => roles.has(s?.role));
  if (!rawSections.length) errors.push("Sem secções.");
  rawSections.forEach((s: any, k: number) => {
    for (const r of Array.isArray(s.ranges) ? s.ranges : []) {
      if (!Number.isInteger(r?.from) || !Number.isInteger(r?.to) || r.from < 1 || r.to > total || r.from > r.to) { errors.push(`Range ${r?.from}-${r?.to} is outside 1-${total}.`); continue; }
      for (let n = r.from; n <= r.to; n++) {
        if (owner[n] >= 0 && owner[n] !== k) errors.push(`Item ${say(n)} is in two sections.`);
        else owner[n] = k;
      }
    }
  });
  for (let n = 1; n <= total; n++) {
    if (owner[n] >= 0) continue;
    if (items[n - 1].kind === "text" && items[n - 1].text.length > 40) errors.push(`Item ${say(n)} is in no section.`);
    owner[n] = Math.max(0, owner[n - 1]); // a small label belongs with what precedes it
  }
  const members = rawSections.map((_: any, k: number) => owner.flatMap((o, n) => (n && o === k ? [n] : [])));
  const sections: MapSection[] = rawSections.map((s: any, k: number) => {
    const own = new Set<number>(members[k]);
    const mine = (n: number) => (own.has(n) ? n : 0);
    const list = (v: unknown) => ints(v).map(mine).map(text).filter(Boolean);
    const section: MapSection = {
      role: s.role as SectionRole, name: String(s.name || "").slice(0, 80), items: members[k],
      title: text(mine(int(s.title))), subtitle: text(mine(int(s.subtitle))), texts: list(s.texts), image: visual(mine(int(s.image))), caption: text(mine(int(s.caption))),
      reviews: (Array.isArray(s.reviews) ? s.reviews : []).map((r: any) => ({ name: text(mine(int(r?.name))), nameText: String(r?.nameText || "").trim().slice(0, 60), texts: list(r?.texts), photo: visual(mine(int(r?.photo))) })).filter((r: any) => r.texts.length),
      faq: (Array.isArray(s.faq) ? s.faq : []).map((q: any) => ({ question: text(mine(int(q?.question))), answers: list(q?.answers) })).filter((q: any) => q.question),
    };
    const where = `Section "${section.name}" (${section.role})`;
    if (section.role === 'reviews') {
      const firstReview = Math.min(...section.reviews.flatMap(r => [r.photo, r.name, ...r.texts]).filter(n => n > 0));
      const hasSummaryImage = members[k].some((n: number) => n < firstReview && items[n - 1].kind === 'image');
      const printed = members[k].map((n: number) => items[n - 1].text).join(' ');
      const figure = (v: unknown, pattern: RegExp) => {
        const value = typeof v === 'string' ? v.trim().slice(0, 24) : '';
        return pattern.test(value) && (hasSummaryImage || printed.includes(value)) ? value : undefined;
      };
      section.rating = figure(s.rating, /^[0-5][.,]\d(?:\s*\/\s*5)?$/);
      section.reviewCount = figure(s.reviewCount, /^\d[\d.,\s]*\+?$/);
    }
    if (section.role === "feature" && (!section.title || !section.texts.length)) errors.push(`${where} needs title and texts; use story or other when it is not a feature.`);
    if (section.role === "reviews" && !section.reviews.length) errors.push(`${where} lists no reviews.`);
    if (section.role === "faq" && !section.faq.length) errors.push(`${where} lists no questions.`);
    for (const q of section.faq) if (!q.answers.length) errors.push(`${where}: question ${say(q.question)} has no answer.`);
    if (["feature", "reviews", "faq"].includes(section.role)) {
      const placed = new Set([section.title, section.subtitle, section.caption, ...section.texts, ...section.reviews.flatMap((r) => [r.name, ...r.texts]), ...section.faq.flatMap((q) => [q.question, ...q.answers])]);
      for (const n of section.items) if (text(n) && items[n - 1].text.length > 60 && !placed.has(n)) errors.push(`${where}: text ${say(n)} is in none of its fields.`);
    }
    return section;
  });
  const length = (list: number[]) => list.reduce((sum, n) => sum + (items[n - 1].kind === "text" ? items[n - 1].text.length : 0), 0);
  for (const s of sections) {
    const limit = { junk: 500, sticky: 500, breadcrumb: 400, urgency: 700, hero: 3500 }[s.role as string];
    if (limit && length(s.items) > limit) errors.push(`Section "${s.name}" (${s.role}) removes ${length(s.items)} characters: real copy must have a kept role.`);
  }
  const kept = length(sections.filter((s) => !isDropped(s.role)).flatMap((s) => s.items));
  const judged = length(sections.filter((s) => !["footer", "navigation", "popup", "bundles"].includes(s.role)).flatMap((s) => s.items));
  if (judged && kept < judged * 0.5) errors.push(`Only ${kept} of ${judged} characters of copy are kept.`);
  const title = text(int(raw?.title));
  if (!title) errors.push("title must be a text item.");
  else if (page === "content" && sections[owner[title]]?.role !== "hero") errors.push("The title of the content page must be in the hero section.");
  else if (page === "advertorial" && isDropped(sections[owner[title]]?.role ?? "junk")) errors.push("The article title must be in a kept section.");
  const heroes = sections.filter((s) => s.role === "hero").length;
  if (page === "content" ? heroes !== 1 : heroes) errors.push(page === "content" ? "The content page needs exactly one hero section." : "The advertorial has no hero section: use article_header.");
  // Figures are copied, never invented: they must be printed on the page.
  const printed = items.map((x) => x.text).join(" ");
  const quoted = (v: unknown) => { const s = String(v || "").trim().slice(0, 24); return s && digits(s) && printed.includes(s) ? s : ""; };
  const h = raw?.hero ?? {};
  const map: PageMap = {
    digest, keys: items.map((x) => x.key), texts: items.map((x) => x.text), kinds: items.map((x) => x.kind), title,
    headings: ints(raw?.headings).map(text).filter((n) => n && !isDropped(sections[owner[n]]?.role ?? "junk")),
    sections,
    hero: {
      title, price: text(int(h.price)), cta: text(int(h.cta)), caption: text(int(h.caption)),
      usps: (Array.isArray(h.usps) ? h.usps : []).map((u: unknown) => ints(u).map(text).filter(Boolean)).filter((u: number[]) => u.length).slice(0, 5),
      review: ints(h.review).map(text).filter(Boolean), reviewer: String(h.reviewer || "").trim().slice(0, 60),
      rating: quoted(h.rating), reviewCount: quoted(h.reviewCount), image: visual(int(h.image)), gallery: ints(h.gallery).map(visual).filter(Boolean),
    },
    customerCount: quoted(raw?.customerCount),
  };
  return { map, errors: [...new Set(errors)] };
}

/**
 * Reads the captured pages with one agent call (one more only when the answer does not
 * account for the whole page) and keeps the map in the project. Pages already mapped from the
 * same capture are not read again.
 */
export async function ensurePageMaps(options: {
  root: string; id: string; project: string; country: string; captured: CapturedPage[]; task: TriageTask; progress?: (message: string) => void;
}): Promise<{ maps: PageMapFile; usage: TokenUsage | null; read: boolean }> {
  const { root, id, project } = options;
  const maps: PageMapFile = (await readPageMaps(project)) ?? { version: 1, people: [], notes: [], pages: {} };
  let usage: TokenUsage | null = null, read = false;
  for (const competitor of [...new Set(options.captured.map((c) => c.competitor))]) {
    const pages = [];
    for (const source of options.captured.filter((c) => c.competitor === competitor && c.capture.visualArchive)) {
      const digest = await snapshotDigest(source.capture.visualArchive!);
      if (maps.pages[`${competitor}/${source.page}`]?.digest !== digest) pages.push({ source, digest, items: await pageItems(source, project, id) });
    }
    if (!pages.length) continue;
    options.progress?.("O agente está a ler a estrutura das páginas do concorrente.");
    const directory = path.join(root, "tmp/product-media-jobs", id, `page-reader-${competitor}`);
    await mkdir(directory, { recursive: true });
    const images = (await Promise.all(pages.map((p) => pageSheets(p.source, p.items, project, id, directory)))).flat();
    const [template, rules] = await Promise.all([
      readFile(path.join(root, "agents/prompts/05-page-reader.md"), "utf8"),
      readFunnelRules(root, "reading"),
    ]);
    const listing = pages.map((p) => `## ${p.source.page} (items 1-${p.items.length})\n${p.items.map(line).join("\n")}`).join("\n\n");
    let correction = "";
    for (let attempt = 1; ; attempt++) {
      const values: Record<string, string> = { COUNTRY: options.country, PAGES: listing, CORRECTION: correction, FUNNEL_RULES: rules };
      const response = await options.task(template.replace(/\{\{([A-Z]+)\}\}/g, (_m, k) => values[k] ?? ""), directory, path.join(root, "agents/references/page-map.schema.json"), false, undefined, images, 15);
      read = true;
      if (response.usage) {
        const u = response.usage as TokenUsage;
        const old = usage as TokenUsage | null;
        usage = {
          inputTokens: (old?.inputTokens ?? 0) + u.inputTokens,
          cachedInputTokens: (old?.cachedInputTokens ?? 0) + u.cachedInputTokens,
          outputTokens: (old?.outputTokens ?? 0) + u.outputTokens,
        };
      }
      await writeFile(path.join(directory, `answer-${attempt}.json`), JSON.stringify(response.result, null, 1));
      const checked = pages.map((p) => ({ p, ...validatePageMap((response.result?.pages ?? []).find((x: any) => x.page === p.source.page), p.items, p.source.page, p.digest) }));
      const errors = checked.flatMap((c) => c.errors.map((e) => `${c.p.source.page}: ${e}`));
      if (!errors.length) {
        for (const c of checked) maps.pages[`${competitor}/${c.p.source.page}`] = c.map;
        const people = (Array.isArray(response.result?.people) ? response.result.people : [])
          .map((x: any) => ({ source: String(x?.source || "").trim(), target: String(x?.target || "").trim() }))
          .filter((x: any) => x.source.length >= 3 && x.target && listing.includes(x.source));
        for (const person of people) if (!maps.people.some((x) => x.source === person.source)) maps.people.push(person);
        maps.notes = [...new Set([...maps.notes, ...(response.result?.notes ?? []).map(String)])].slice(0, 20);
        await writePageMaps(project, maps);
        break;
      }
      if (attempt >= ATTEMPTS) throw Error("O agente não conseguiu descrever a página toda: " + errors.slice(0, 6).join(" "));
      correction = `Your previous answer was rejected by code. Fix exactly these problems and return the complete answer again:\n- ${errors.slice(0, 40).join("\n- ")}\nPrevious answer: ${JSON.stringify(response.result)}\n`;
    }
  }
  return { maps, usage, read };
}
