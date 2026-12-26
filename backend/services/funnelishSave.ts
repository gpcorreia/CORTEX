// Section 5 · Save: writes the approved pages into the duplicated funnel as native,
// editable Funnelish pages (one editor revision per page, reason "save"), then verifies
// them in the editor and in the preview. Never publishes: publish requests are blocked.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Page, BrowserContext, Response } from "playwright";
import { atomicWrite } from "./atomicWrite.js";
import type { FunnelishSession } from "./funnelishBrowser.js";
import { openPageEditor, stepEditorUrl } from "./funnelishEditor.js";
import { decodeConfig, encodeConfig, getPage, listFunnelPages, listSteps, productImageFolder, type FunnelishApi } from "./funnelishApi.js";
import type { Library } from "./funnelishLibrary.js";
import { STORE_BUNDLES_ID, lostComponents, convertPage, configTexts, layoutImages, storeOfferRows, textOf, walkConfig, type ConvertReport, type NativeConfig } from "./funnelishConvert.js";
import { extractPageLayout, serveApproved, APPROVED_ORIGIN, type AssetResolver, type LayoutNode } from "./funnelishLayout.js";
import { localProjectFile } from "./funnelPreview.js";
import type { Payments } from "./inputs.js";
import type { StoreOffers } from "./funnelishLibrary.js";
import { configQaNotes, approvedTextCoverage } from "./funnelQa.js";
import { captureVerificationPage } from "./pageVerification.js";
import { dynamicDateScript, withoutDynamicDate } from "./dynamicDate.js";

/** Freeze the editor's `latest` preview alias to the revision under verification. */
export function revisionPreview(url: string, revision: string | null) {
  if (!revision) return url;
  const pinned = new URL(url);
  pinned.searchParams.set("revision", revision);
  return pinned.href;
}

export const SAVE_PAGES = ["advertorial", "content", "checkout", "upsell-purchase", "thank-you", "upsell-thank-you"] as const;
export type SavePage = (typeof SAVE_PAGES)[number];
const STEP_NAMES: Record<SavePage, string> = {
  advertorial: "advertorial",
  content: "salespage",
  checkout: "checkout",
  "upsell-purchase": "upsellpurchase",
  "thank-you": "thankyoupage",
  "upsell-thank-you": "upsellthankyou",
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const EDITOR = "https://editor.v2.funnelish.com";
export const editorUrl = (f: number | string, s: number | string, p: number | string) =>
  stepEditorUrl(f, s, p);

export interface PageVerification {
  at: string;
  ok: boolean;
  checks: Record<string, { ok: boolean; detail: string }>;
  screenshots: string[];
}
export interface SavedPage {
  page: SavePage;
  stepId: number;
  pageId: number;
  name: string;
  abPercent: number;
  source: string;
  sourceHash: string;
  /** Fingerprint of the conversion (converter code, reference structures, theme colour). */
  converter?: string;
  baseRevision: string | null;
  revision: string | null;
  savedAt: string | null;
  editorUrl: string;
  previewUrl: string | null;
  report: Omit<ConvertReport, "removed"> & { removed: number };
  verification: PageVerification | null;
  error?: string;
  /** Not sent, and why (a page edited by hand in Funnelish). */
  skipped?: string;
}

/** Why a funnel page must not be sent (null: send it). `last` is our latest record of it, if any. */
export function skipReason(
  ref: { name: string; lastRevision: string | null },
  last: (Pick<SavedPage, "revision"> & Partial<Pick<SavedPage, "baseRevision" | "skipped">>) | undefined,
) {
  // Changed in Funnelish after our last save: the user edited it by hand, and it is theirs now.
  if (last?.revision && ref.lastRevision && ref.lastRevision !== last.revision)
    return `editada à mão no Funnelish depois da nossa gravação (nossa revisão ${last.revision}, atual ${ref.lastRevision}); não é sobrescrita`;
  // Never sent (Shopify variants were skipped 2026-12-18 to 2026-12-24) and no longer the revision
  // seen then: the user built it by hand meanwhile.
  if (last && !last.revision && last.skipped && last.baseRevision && ref.lastRevision && ref.lastRevision !== last.baseRevision)
    return `editada à mão no Funnelish sem gravação nossa (revisão inicial ${last.baseRevision}, atual ${ref.lastRevision}); não é sobrescrita`;
  return null;
}
const CONVERTER_FILES = ["funnelishConvert.ts", "funnelishLayout.ts", "funnelishLibrary.ts", "libraryAdaptation.ts"];
const ASSET_UPLOAD_VERSION = "local-svg-as-png-v1";
/** The sales page variant sent for each kind of payment (user, 2026-12-25): the Shopify variant
 *  sells on the page itself, the other one goes to the funnel's Stripe checkout. */
export function unusedVariant(ref: { page: string; name: string }, payments: Payments | undefined, all: { page: string; name: string }[]) {
  if (ref.page !== "content" || !payments || payments === "both") return null;
  const shopify = (r: { name: string }) => /shopify/i.test(r.name);
  // A funnel with a single variant keeps it.
  if (!all.some((r) => r.page === "content" && shopify(r) === (payments === "shopify"))) return null;
  if (shopify(ref) === (payments === "shopify")) return null;
  return `os parâmetros pedem só ${payments === "shopify" ? "Shopify Payments" : "Stripe"}`;
}
/** Changes whenever the conversion would produce a different config for the same approved page. */
export function conversionFingerprint(library: unknown, brandColour?: string, payments?: Payments, storeOffers?: StoreOffers) {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const h = createHash("sha256");
  for (const f of CONVERTER_FILES) {
    try { h.update(readFileSync(path.join(dir, f))); } catch { h.update(f); }
  }
  h.update(ASSET_UPLOAD_VERSION).update(JSON.stringify(library ?? null)).update(brandColour ?? "").update(JSON.stringify([payments ?? "both", storeOffers ?? null]));
  return h.digest("hex").slice(0, 16);
}
export interface SaveRecord {
  funnelId: number;
  approved: { fingerprint: string; approvedAt: string; competitor: number };
  assets: Record<string, string>;
  pages: Record<string, SavedPage>;
  completedAt: string | null;
  updatedAt: string;
}

export const saveRecordFile = (projectPath: string) => path.join(projectPath, "funil", "funnelish-save.json");
export async function readSaveRecord(projectPath: string, file = saveRecordFile(projectPath)): Promise<SaveRecord | null> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}
async function writeSaveRecord(file: string, record: SaveRecord) {
  record.updatedAt = new Date().toISOString();
  await atomicWrite(file, JSON.stringify(record, null, 2) + "\n");
}

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".css": "text/css" };
const contentType = (file: string) => TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";

/** Maps the approved preview's asset URLs (/api/workflows/<id>/translation/assets/<key>) to project files. */
export function approvedAssets(projectPath: string, assets: Record<string, string>) {
  const fileOf = (url: string) => {
    const m = url.match(/\/translation\/assets\/([a-f0-9]{24})(?:[?#].*)?$/);
    const relative = m ? assets[m[1]] : undefined;
    return relative ? localProjectFile(projectPath, relative) : null;
  };
  return {
    fileOf,
    resolve: async (pathname: string) => {
      const file = fileOf(pathname);
      return file ? { body: await readFile(file), contentType: contentType(file) } : null;
    },
  };
}

const origins = new Map<string, Promise<Record<string, string>>>();
async function templateOrigin(file: string): Promise<string | null> {
  const dir = path.dirname(file);
  if (!origins.has(dir))
    origins.set(dir, readFile(path.join(dir, "origins.json"), "utf8").then((t) => JSON.parse(t), () => ({})));
  return (await origins.get(dir)!)[path.basename(file)] ?? null;
}

/** Upload every image the layout needs into the product's image folder (cached by folder and content hash in the record). */
export async function uploadLayoutImages(
  api: FunnelishApi,
  layout: LayoutNode,
  fileOf: (url: string) => string | null,
  cache: Record<string, string>,
  log: (m: string) => void,
  folderId = 0,
) {
  const map = new Map<string, string | null>();
  for (const src of layoutImages(layout)) {
    if (/^https:\/\/(images|img)\.funnelish\.com\//.test(src)) {
      map.set(src, src);
      continue;
    }
    const file = fileOf(src);
    if (!file) {
      map.set(src, null);
      continue;
    }
    // A template image keeps the template's own Funnelish link (origins.json is
    // written next to the materialized library archive): no copy is uploaded.
    const origin = await templateOrigin(file);
    if (origin) {
      map.set(src, origin);
      continue;
    }
    try {
      const original = await readFile(file);
      let bytes = original, ext = path.extname(file).toLowerCase() || ".png", mime = contentType(file);
      if (ext === ".svg") {
        // Funnelish accepts SVG uploads but its CDN serves them as text/plain,
        // so browsers reject them as images. Keep the original and upload a
        // transparent raster copy; cache the actual upload bytes, not the SVG.
        bytes = await sharp(original, { density: 192 }).resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).png().toBuffer();
        ext = ".png"; mime = "image/png";
      }
      const hash = createHash("sha256").update(bytes).digest("hex");
      const key = folderId ? `${folderId}:${hash}` : hash;
      if (!cache[key]) {
        cache[key] = await api.uploadImage(bytes, hash.slice(0, 16) + ext, mime, folderId);
        log(`Imagem enviada: ${path.basename(file)}`);
      }
      map.set(src, cache[key]);
    } catch (error) {
      log(`Imagem não enviada (${path.basename(file)}): ${(error as Error).message}`);
      map.set(src, null);
    }
  }
  return (src: string) => map.get(src) ?? null;
}

// ---------------- editor ----------------

// Finds the page editor component through the Vue vnode tree (works in production builds).
const FIND_EDITOR = String.raw`(() => {
  const app = document.querySelector("#app"); if (!app || !app._vnode) return null;
  let found = null; const seen = new Set();
  const walk = (v) => { if (!v || found || typeof v !== "object") return;
    if (v.component && !seen.has(v.component)) { seen.add(v.component); const p = v.component.proxy; if (p && typeof p.autoSaveChanges === "function") { found = p; return; } walk(v.component.subTree); }
    if (Array.isArray(v.children)) v.children.forEach(walk); if (v.suspense) walk(v.suspense.activeBranch); };
  walk(app._vnode); return found;
})()`;
const EDITOR_STATE = `(() => { const e = ${FIND_EDITOR}; if (!e) return null; const c = e.$store?.state?.page?.editor?.content; return { funnelDrafts: !!e.funnelDrafts, isFunnelPage: !!e.isFunnelPage, revisionId: e.revisionId || null, previewUrl: e.previewUrl || null, sections: c?.children?.length ?? 0, saving: !!e.saving }; })()`;
const EDITOR_SAVE = `(async () => { const e = ${FIND_EDITOR}; if (!e) return { error: "editor não encontrado" }; if (!e.isFunnelPage || !e.funnelDrafts) return { error: "página sem rascunhos: a gravação publicaria" }; await e.autoSaveChanges("save"); return { revisionId: e.revisionId || null, failed: !!e.failedToSave, conflict: e.saveConflict ? JSON.stringify(e.saveConflict) : null }; })()`;

const guarded = new WeakSet<Page | BrowserContext>();
async function blockPublish(page: Page | BrowserContext, log: (m: string) => void) {
  if (guarded.has(page)) return;
  await page.route(/publish/i, (r) => {
    log(`Pedido de publicação bloqueado: ${r.request().method()} ${new URL(r.request().url()).pathname}`);
    return r.abort();
  });
  guarded.add(page);
}

async function waitEditor(page: Page, minSections = 1, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const s = (await page.evaluate(EDITOR_STATE).catch(() => null)) as any;
    if (s && s.sections >= minSections) return s;
    await page.waitForTimeout(1000);
  }
  throw Error("O editor do Funnelish não carregou a página a tempo.");
}

/**
 * Loads the editor with our config in place of the stored one and lets the editor itself
 * save it: it renders the html from that config and posts one revision (reason "save").
 */
export async function saveConfigInEditor(
  session: FunnelishSession,
  api: FunnelishApi,
  ref: { funnelId: number; stepId: number; pageId: number },
  config: NativeConfig,
  expectedBase: string,
  log: (m: string) => void,
) {
  const current = await getPage(api, ref.funnelId, ref.stepId, ref.pageId);
  if (current.last_revision_id !== expectedBase)
    throw Error(`A página ${ref.pageId} mudou entretanto (revisão ${current.last_revision_id}, esperada ${expectedBase}). Revê antes de gravar.`);
  const launcher = await session.context.newPage();
  let page: Page | undefined;
  const configRoute = `**/wfunnels/${ref.funnelId}/steps/${ref.stepId}/pages/${ref.pageId}?blobs=true`;
  const posts: { status: number; body: any }[] = [];
  const onResponse = async (r: Response) => {
    if (r.request().method() === "POST" && /\/revisions$/.test(new URL(r.url()).pathname)) {
      let body: any = null;
      try { body = await r.json(); } catch {}
      posts.push({ status: r.status(), body });
    }
  };
  try {
    await blockPublish(session.context, log);
    const injected = encodeConfig(config);
    await session.context.route(configRoute, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      body.config = injected;
      await route.fulfill({ response, json: body });
    });
    session.context.on("response", onResponse);
    page = await openPageEditor(launcher, ref);
    await waitEditor(page);
    await page.waitForTimeout(3000); // let the canvas render every component
    const result = (await Promise.race([
      page.evaluate(EDITOR_SAVE),
      new Promise((r) => setTimeout(() => r({ timeout: true }), 120_000)),
    ])) as any;
    if (result?.error) throw Error(result.error);
    const after = await getPage(api, ref.funnelId, ref.stepId, ref.pageId);
    const post = posts.at(-1);
    if (result?.timeout) {
      // Confirm whether the revision was created before anyone repeats the save.
      if (after.last_revision_id === expectedBase) throw Error("A gravação excedeu o tempo e não criou revisão. Podes repetir.");
      log(`Gravação excedeu o tempo, mas a revisão ${after.last_revision_id} foi criada.`);
    } else if (result?.conflict || (post && post.status >= 400)) {
      throw Error(`Conflito ao gravar a página ${ref.pageId}: revisão atual ${after.last_revision_id}. Nada foi repetido.`);
    } else if (!post) throw Error("O editor não enviou a gravação.");
    if (after.last_revision_id === expectedBase) throw Error("A gravação não criou uma revisão nova.");
    return { revision: after.last_revision_id as string, page: after };
  } finally {
    session.context.off("response", onResponse);
    await session.context.unroute(configRoute);
    if (page) await page.close().catch(() => undefined);
    await launcher.close().catch(() => undefined);
  }
}

// ---------------- verification ----------------

const words = (s: string) => textOf(s).toLowerCase().split(/\s+/).filter((w) => w.length > 2);
function coverage(expected: string[], actual: string) {
  const have = new Set(words(actual));
  const want = expected.flatMap(words);
  if (!want.length) return 1;
  return want.filter((w) => have.has(w)).length / want.length;
}

/** Visible text of a page, without the Funnelish product widgets: the package list and the
 *  order summary are drawn by Funnelish from the step's products (sent and checked by
 *  funnelishProducts.ts), while the approved local page still shows the template's sample
 *  offers. Comparing them failed a correct checkout (Ear Cleaner, 2026-12-23: 94.2%, every
 *  missing word a sample price or "Priority Shipping"). */
export const VISIBLE_TEXT = `(() => { const out = []; const w = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) { const p = c.parentElement; if (p && p.offsetParent !== null && c.nodeValue.trim()) out.push(c.nodeValue.trim()); } else if (c.nodeType === 1 && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(c.tagName) && !(c.classList && (c.classList.contains("product-list") || c.classList.contains("order-summary")))) w(c); } }; w(document.body); return out.join(" "); })()`;
const IMAGES = `Promise.all([...document.images].map((i) => { i.loading = "eager"; if (i.dataset.src && (!i.getAttribute("src") || i.getAttribute("src").startsWith("data:"))) i.src = i.dataset.src; return i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 8000); }); })).then(() => [...document.images].filter((i) => i.offsetParent !== null).map((i) => ({ src: i.currentSrc || i.src, ok: i.naturalWidth > 0, w: Math.round(i.getBoundingClientRect().width) })))`;

async function scrollThrough(page: Page) {
  await page.evaluate(`(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); })()`);
}

/**
 * Reopens the page in the editor (stored config, no injection) and in the preview, after a
 * reload, and compares it with the approved page at the same widths.
 */
export async function verifyNativeSlotGeometry(page: Page, config: NativeConfig): Promise<{ ok: boolean; detail: string }> {
  const ids = new Set<string>();
  walkConfig(config.editor.content, n => {
    if (n.type !== "custom") return;
    const html = n.parent_states?.default?.states?.default?.style?.desktop?.html ?? "";
    for (const match of html.matchAll(/\.el-(\d+)\.container/g)) ids.add(match[1]);
  });
  const result = await page.evaluate(`(ids => {
    let checked = 0; const failed = [];
    for (const id of ids) {
      const parent = document.querySelector('.el-' + id + '.container');
      if (!parent || !parent.getBoundingClientRect().width) continue;
      const ps = getComputedStyle(parent);
      if (ps.display !== 'flex' || !ps.flexDirection.startsWith('row')) continue;
      const room = parent.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight);
      for (const child of parent.children) {
        const cs = getComputedStyle(child), actual = child.getBoundingClientRect().width;
        if (!actual || cs.flexGrow !== '0' || !cs.flexBasis.endsWith('%')) continue;
        const expected = room * parseFloat(cs.flexBasis) / 100;
        checked++;
        if (expected > 0 && Math.abs(actual - expected) > Math.max(3, expected * 0.08)) failed.push(Math.round(actual) + 'px vs ' + Math.round(expected) + 'px');
      }
    }
    return {checked, failed};
  })(${JSON.stringify([...ids])})`) as { checked: number; failed: string[] };
  return { ok: !result.failed.length, detail: `${result.checked} larguras verificadas; ${result.failed.length} diferenças` + (result.failed.length ? ` (${result.failed.slice(0, 3).join(", ")})` : "") };
}

export async function verifySavedPage(
  session: FunnelishSession,
  api: FunnelishApi,
  saved: SavedPage,
  funnelId: number,
  sent: NativeConfig,
  approvedHtml: string,
  resolve: AssetResolver,
  dir: string,
): Promise<PageVerification> {
  const checks: PageVerification["checks"] = {};
  const shots: string[] = [];
  const set = (k: string, ok: boolean, detail: string) => (checks[k] = { ok, detail });
  await mkdir(dir, { recursive: true });

  // 1. Persistence: the stored revision, config and html are the ones we sent.
  const stored = await getPage(api, funnelId, saved.stepId, saved.pageId);
  set("revisão", stored.last_revision_id === saved.revision, `última ${stored.last_revision_id}, gravada ${saved.revision}`);
  set("não publicado", stored.published_revision_id !== saved.revision, `publicada ${stored.published_revision_id}`);
  const storedConfig: NativeConfig = decodeConfig(stored.config);
  const idsOf = (c: NativeConfig) => { const s = new Set<string>(); walkConfig(c.editor.content, (n) => n.id !== undefined && n.type && s.add(String(n.id))); return s; };
  const sentIds = idsOf(sent), storedIds = idsOf(storedConfig);
  const missing = [...sentIds].filter((id) => !storedIds.has(id));
  set("config persistido", missing.length === 0, `${storedIds.size} componentes; em falta ${missing.length}`);
  const texts = configTexts(sent);
  const storedTexts = configTexts(storedConfig).join(" ");
  const cfgCov = coverage(texts, storedTexts);
  set("texto no config", cfgCov >= 0.99, `cobertura ${(cfgCov * 100).toFixed(1)}%`);
  const htmlCov = coverage(texts, stored.html);
  set("html = config", htmlCov >= 0.97, `texto do config presente no html: ${(htmlCov * 100).toFixed(1)}%`);

  // 2. Editability: every component is a separate element in the editor canvas.
  const launcher = await session.context.newPage();
  let editor: Page | undefined;
  try {
    await blockPublish(session.context, () => undefined);
    editor = await openPageEditor(launcher, { funnelId, stepId: saved.stepId, pageId: saved.pageId });
    const state = await waitEditor(editor);
    await editor.reload({ waitUntil: "domcontentloaded" });
    const again = await waitEditor(editor);
    await editor.waitForTimeout(4000);
    const previewUrl = again.previewUrl || state.previewUrl;
    saved.previewUrl = previewUrl ? revisionPreview(previewUrl, saved.revision) : null;
    const found = (await Promise.all(editor.frames().map((f) => f.evaluate(`[...document.querySelectorAll("[class*='el-'],[data-eid],[id^='el-']")].flatMap((e) => [...e.classList].filter((c) => /^el-\\d+$/.test(c)).map((c) => c.slice(3)).concat(e.getAttribute("data-eid") || [], (e.id || "").replace(/^el-/, "")))`).catch(() => [])))).flat() as string[];
    const inCanvas = new Set(found);
    // The desktop canvas does not render components hidden on desktop (or inside hidden parents).
    const hidden = new Set<string>();
    const mark = (n: any, under: boolean) => {
      const h = under || n.parent_states?.default?.states?.default?.style?.desktop?.visible === false;
      if (h && n.id !== undefined) hidden.add(String(n.id));
      // A closed FAQ renders its body only when opened.
      const closed = n.type === "faq" && n.parent_states?.default?.states?.default?.style?.desktop?.isActive?.booleanValue === false;
      for (const c of n.children ?? []) if (c && typeof c === "object") (c.id === undefined && Array.isArray(c.children) ? c.children : [c]).forEach((g: any) => mark(g, h || closed));
    };
    mark(storedConfig.editor.content, false);
    const absent = [...storedIds].filter((id) => !inCanvas.has(id) && !hidden.has(id));
    set("editável no editor", absent.length <= Math.max(2, storedIds.size * 0.02), `${storedIds.size - absent.length}/${storedIds.size} componentes no canvas` + (absent.length ? `; ausentes: ${absent.slice(0, 8).join(", ")}` : ""));
    const file = path.join(dir, "editor.png");
    await editor.screenshot({ path: file });
    shots.push(file);
  } finally {
    if (editor) await editor.close().catch(() => undefined);
    await launcher.close().catch(() => undefined);
  }

  // 3. Preview against the approved page, desktop and mobile.
  // The bundles row of a Shopify variant is not in the approved page: its height is not a difference.
  const offers = [...storeOfferRows(sent.editor.content).map((r) => `.section_row.el-${r.id}`), `#${STORE_BUNDLES_ID}`];
  const offersHeight = offers.length ? `[...document.querySelectorAll(${JSON.stringify(offers.join(","))})].reduce((h, r) => h + Math.round(r.getBoundingClientRect().height), 0)` : "0";
  if (!saved.previewUrl) set("pré-visualização", false, "sem URL de pré-visualização");
  else {
    const approved = await session.context.newPage();
    const preview = await session.context.newPage();
    try {
      await serveApproved(approved, approvedHtml, resolve);
      for (const [label, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]] as const) {
        await approved.setViewportSize({ width, height });
        await preview.setViewportSize({ width, height });
        await approved.goto(APPROVED_ORIGIN + "/approved", { waitUntil: "load", timeout: 120_000 });
        await scrollThrough(approved);
        await preview.goto(saved.previewUrl, { waitUntil: "load", timeout: 90_000 });
        await preview.reload({ waitUntil: "load", timeout: 90_000 });
        await scrollThrough(preview);
        const pImgs = (await preview.evaluate(IMAGES)) as { src: string; ok: boolean; w: number }[];
        const pText = (await preview.evaluate(VISIBLE_TEXT)) as string;
        const aText = (await approved.evaluate(VISIBLE_TEXT).catch(() => "")) as string;
        const cov = coverage([aText], pText);
        set(`texto ${label}`, cov >= 0.95, `texto aprovado presente na pré-visualização: ${(cov * 100).toFixed(1)}%`);
        const broken = pImgs.filter((i) => !i.ok);
        set(`imagens ${label}`, broken.length === 0, `${pImgs.length - broken.length}/${pImgs.length} carregadas` + (broken.length ? `; falham: ${broken.slice(0, 3).map((b) => b.src.slice(-50)).join(", ")}` : ""));
        const pH = (await preview.evaluate(`document.documentElement.scrollHeight - ${offersHeight}`)) as number;
        const aH = (await approved.evaluate("document.documentElement.scrollHeight").catch(() => 0)) as number;
        const sw = (await preview.evaluate("document.documentElement.scrollWidth")) as number;
        set(`largura ${label}`, sw <= width + 2, `largura do conteúdo ${sw}px para ${width}px`);
        const geometry = await verifyNativeSlotGeometry(preview, sent);
        set(`geometria ${label}`, geometry.ok, geometry.detail);
        set(`altura ${label}`, !aH || Math.abs(pH - aH) / aH <= 0.25, `pré-visualização ${pH}px, aprovado ${aH}px`);
        for (const [name, p] of [["preview", preview], ["aprovado", approved]] as const) {
          const file = path.join(dir, `${name}-${label}.png`);
          const captured = await captureVerificationPage(p, file).then(() => true, () => false);
          set(`captura ${name} ${label}`, captured, captured ? path.basename(file) : "Falha ao capturar a página completa");
          if (captured) shots.push(file);
        }
        // Per-section screenshots of the preview, for side-by-side review.
        const count = (await preview.evaluate(`document.querySelectorAll("section.section").length`)) as number;
        for (let i = 0; i < Math.min(count, 30); i++) {
          const el = preview.locator("section.section").nth(i);
          if (!(await el.isVisible().catch(() => false))) continue;
          const file = path.join(dir, `preview-${label}-s${String(i + 1).padStart(2, "0")}.png`);
          await el.screenshot({ path: file }).catch(() => undefined);
          shots.push(file);
        }
      }
      // CTAs: every clickable native component has an action.
      const ctas: string[] = [];
      walkConfig(storedConfig.editor.content, (n) => {
        const st = n.parent_states?.default?.states?.default;
        if (/^(button|buttonV2)$/.test(n.type) && !st?.interaction?.onClick?.length) ctas.push(String(n.id));
      });
      set("CTAs com destino", ctas.length === 0, ctas.length ? `sem ação: ${ctas.join(", ")}` : "todos os botões têm ação nativa");
    } finally {
      await approved.close().catch(() => undefined);
      await preview.close().catch(() => undefined);
    }
  }
  const ok = Object.values(checks).every((c) => c.ok);
  return { at: new Date().toISOString(), ok, checks, screenshots: shots };
}

// ---------------- orchestration ----------------

export interface SaveTarget {
  projectPath: string;
  funnelId: number;
  approved: { fingerprint: string; approvedAt: string; pages: { competitor: number; page: string; output: string }[] };
  assets: Record<string, string>;
  /** Where progress is kept (default funil/funnelish-save.json); tests on a copy use another file. */
  recordFile?: string;
  /** Brand name (accented in the comparison table title). */
  productName?: string;
  /** Theme colour of the product (section 4's product colour); the library blocks use it as their brand colour. */
  brandColour?: string;
  /** Reference structures from funnelish-library/components. */
  library?: Library;
  /** Where the customer pays: decides the sales page variants that are sent. */
  payments?: Payments;
  /** Bundles for the Shopify variant (photos project-relative). */
  storeOffers?: StoreOffers;
  locale?: string;
}

/** Steps and pages of the funnel, matched to the six approved pages. */
export async function funnelPageRefs(api: FunnelishApi, funnelId: number) {
  const steps = await listSteps(api, funnelId);
  const pages = await listFunnelPages(api, funnelId);
  const out: { page: SavePage; stepId: number; pageId: number; name: string; abPercent: number; lastRevision: string }[] = [];
  for (const p of SAVE_PAGES) {
    const step = steps.find((s: any) => norm(s.name ?? "") === STEP_NAMES[p]);
    if (!step) throw Error(`Passo em falta no funil: ${p}`);
    const stepPages = pages.filter((x) => x.step_id === step.id);
    if (!stepPages.length) throw Error(`Passo sem páginas: ${step.name}`);
    for (const sp of stepPages) out.push({ page: p, stepId: step.id, pageId: sp.page_id, name: `${step.name} · ${sp.name}`, abPercent: sp.ab_percent, lastRevision: sp.last_revision_id });
  }
  return out;
}

export async function saveApprovedPages(
  session: FunnelishSession,
  api: FunnelishApi,
  target: SaveTarget,
  logDir: string,
  log: (m: string) => void,
  only?: SavePage[],
) {
  const competitor = Math.min(...target.approved.pages.map((p) => p.competitor));
  const recordFile = target.recordFile ?? saveRecordFile(target.projectPath);
  let record = await readSaveRecord(target.projectPath, recordFile);
  // Our last save of each page, kept across a new approval (the record restarts then).
  const lastSaved: Record<string, SavedPage> = { ...(record?.funnelId === target.funnelId ? record.pages : {}) };
  if (!record || record.funnelId !== target.funnelId || record.approved.fingerprint !== target.approved.fingerprint)
    record = {
      funnelId: target.funnelId,
      approved: { fingerprint: target.approved.fingerprint, approvedAt: target.approved.approvedAt, competitor },
      assets: record?.assets ?? {},
      pages: {},
      completedAt: null,
      updatedAt: "",
    };
  else if (record.approved.approvedAt !== target.approved.approvedAt) {
    // Same content fingerprint, new approval: pages are checked again (unchanged ones are kept).
    record.approved = { ...record.approved, approvedAt: target.approved.approvedAt, competitor };
    record.completedAt = null;
  }
  const { fileOf, resolve } = approvedAssets(target.projectPath, target.assets);
  const refs = await funnelPageRefs(api, target.funnelId);
  const folderId = target.productName ? await productImageFolder(api, target.productName) : 0;
  if (folderId) log(`Imagens na pasta "${target.productName}" da galeria do Funnelish.`);
  const converter = conversionFingerprint(target.library, target.brandColour, target.payments, target.storeOffers);
  const layoutPage = await session.context.newPage();
  try {
    for (const ref of refs) {
      if (only && !only.includes(ref.page)) continue;
      const key = `${ref.page}:${ref.pageId}`;
      const skip = unusedVariant(ref, target.payments, refs) ?? skipReason(ref, lastSaved[key]);
      if (skip) {
        record.pages[key] = { ...(lastSaved[key] ?? { page: ref.page, stepId: ref.stepId, pageId: ref.pageId, name: ref.name, abPercent: ref.abPercent, source: "", sourceHash: "", baseRevision: ref.lastRevision, revision: null, savedAt: null, editorUrl: editorUrl(target.funnelId, ref.stepId, ref.pageId), previewUrl: null, report: null as any, verification: null }), skipped: skip };
        await writeSaveRecord(recordFile, record);
        log(`${ref.name}: não enviada — ${skip}.`);
        continue;
      }
      if (record.pages[key]?.skipped) delete record.pages[key].skipped;
      const store = ref.page === "content" && /shopify/i.test(ref.name) ? target.storeOffers : undefined;
      if (ref.page === "content" && ref.abPercent === 0 && (target.payments === "shopify" || target.payments === "stripe"))
        log(`${ref.name}: ⚠ está a 0% do tráfego. Antes de publicar, passar esta variante para 100% no Funnelish.`);
      const source = target.approved.pages.find((p) => p.competitor === competitor && p.page === ref.page);
      if (!source) throw Error(`Página aprovada em falta: ${ref.page}`);
      const html = await readFile(localProjectFile(target.projectPath, source.output), "utf8");
      const sourceHash = createHash("sha256").update(html).digest("hex");
      const prev = record.pages[key];
      // A verified save is kept only while the conversion is unchanged: a fix in the converter
      // must reach pages saved before it (Lungs Pills, 2026-12-17: the reviews title and
      // first card were fixed, and the verified pages would have kept the old conversion).
      if (prev?.verification?.ok && prev.revision === ref.lastRevision && prev.sourceHash === sourceHash && prev.converter === converter) {
        log(`${ref.name}: já gravada e verificada (revisão ${prev.revision}).`);
        continue;
      }
      const dir = path.join(logDir, `${ref.page}-${ref.pageId}`);
      await mkdir(dir, { recursive: true });
      log(`${ref.name}: a ler a versão aprovada.`);
      const layout = await extractPageLayout(layoutPage, withoutDynamicDate(html), resolve);
      const asset = await uploadLayoutImages(api, layout.desktop, fileOf, record.assets, log, folderId);
      const photos = Object.values(store?.images ?? {});
      const photo = photos.length ? await uploadLayoutImages(api, { kind: "root", style: { desktop: {} }, children: photos.map((src) => ({ kind: "image", img: { src, alt: "", width: 0, height: 0 }, style: { desktop: {} }, children: [] })) }, (src) => localProjectFile(target.projectPath, src), record.assets, log, folderId) : () => null;
      await writeSaveRecord(recordFile, record);
      let sent: NativeConfig;
      let entry: SavedPage;
      // Only a save whose verification never ran is verified again as it is. A save that
      // FAILED verification is converted and saved again (Lungs Pills, 2026-12-17: a
      // retry only re-checked the broken save, so fixes in the converter never reached it).
      if (prev?.revision && prev.revision === ref.lastRevision && prev.sourceHash === sourceHash && prev.converter === converter && !prev.error && !prev.verification) {
        // Saved earlier, verification pending: verify what is stored.
        sent = decodeConfig((await getPage(api, target.funnelId, ref.stepId, ref.pageId)).config);
        entry = prev;
        log(`${ref.name}: gravada antes (revisão ${prev.revision}); a verificar.`);
      } else {
        const current = await getPage(api, target.funnelId, ref.stepId, ref.pageId);
        const base: NativeConfig = decodeConfig(current.config);
        const { config, report } = convertPage(base, layout.desktop, { asset: (src) => asset(src) ?? photo(src), storeOffers: store, locale: target.locale, library: target.library, productName: target.productName, brandColour: target.brandColour, page: ref.page, pageScript: dynamicDateScript(html) });
        sent = config;
        await writeFile(path.join(dir, "config-enviado.json"), JSON.stringify(config));
        if (store && store.bundles.some((b) => !store.links?.[b.quantity])) log(`${ref.name}: ⚠ bundles sem link do carrinho Shopify: os botões de compra ficam desativados até os links serem preenchidos.`);
        for (const note of configQaNotes(config)) log(`${ref.name}: ⚠ ${note}`);
        await writeFile(path.join(dir, "layout.json"), JSON.stringify(layout));
        entry = {
          page: ref.page, stepId: ref.stepId, pageId: ref.pageId, name: ref.name, abPercent: ref.abPercent,
          source: source.output, sourceHash, converter, baseRevision: current.last_revision_id, revision: null, savedAt: null,
          editorUrl: editorUrl(target.funnelId, ref.stepId, ref.pageId), previewUrl: null,
          report: { ...report, removed: report.removed.length }, verification: null,
        };
        record.pages[key] = entry;
        // Our own components must arrive as components: rebuilt box by box, the comparison lost its
        // icons and background and every other check still passed (Towella, 2026-12-25).
        const lost = lostComponents(layout.desktop, report.library);
        if (lost.length) {
          entry.error = `a conversão desfez componentes da biblioteca (${lost.join(", ")}); página não gravada.`;
          await writeSaveRecord(recordFile, record);
          throw Error(`${ref.name}: ${entry.error}`);
        }
        // Nothing reaches Funnelish without the approved copy: below 95% of the
        // approved text blocks in the config, this page is not saved.
        const coverage = await approvedTextCoverage(html, config);
        if (coverage.ratio < 0.95) {
          entry.error = `só ${Math.round(coverage.ratio * 1000) / 10}% do texto aprovado chegou à conversão (${coverage.missing.length} de ${coverage.total} blocos em falta, p. ex. "${coverage.missing[0]?.slice(0, 80)}"); página não gravada.`;
          await writeSaveRecord(recordFile, record);
          throw Error(`${ref.name}: ${entry.error}`);
        }
        await writeSaveRecord(recordFile, record);
        log(`${ref.name}: ${report.patched} componentes do template atualizados, ${report.created} criados, ${report.removed.length} removidos, ${report.placeholders.length} imagens em espaço reservado.`);
        try {
          const saved = await saveConfigInEditor(session, api, { funnelId: target.funnelId, stepId: ref.stepId, pageId: ref.pageId }, config, current.last_revision_id, log);
          entry.revision = saved.revision;
          entry.savedAt = new Date().toISOString();
          delete entry.error;
        } catch (error) {
          entry.error = (error as Error).message;
          await writeSaveRecord(recordFile, record);
          throw error;
        }
        await writeSaveRecord(recordFile, record);
        log(`${ref.name}: gravada (revisão ${entry.revision}).`);
      }
      entry.verification = await verifySavedPage(session, api, entry, target.funnelId, sent, html, resolve, dir);
      await writeSaveRecord(recordFile, record);
      const failed = Object.entries(entry.verification.checks).filter(([, c]) => !c.ok);
      log(`${ref.name}: verificação ${entry.verification.ok ? "OK" : "com diferenças: " + failed.map(([k, c]) => `${k} (${c.detail})`).join("; ")}`);
    }
  } finally {
    await layoutPage.close().catch(() => undefined);
  }
  const all = refs.every((r) => { const p = record!.pages[`${r.page}:${r.pageId}`]; return p?.skipped || p?.verification?.ok; });
  record.completedAt = all ? new Date().toISOString() : null;
  await writeSaveRecord(recordFile, record);
  return record;
}
