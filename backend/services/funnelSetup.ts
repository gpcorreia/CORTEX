import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite } from "./atomicWrite.js";
import { paymentsOf, readInputs } from "./inputs.js";
import { getMediaJob, jobPaths, type JobPaths } from "./mediaJobs.js";
import { readApprovedTranslation, getTranslationState } from "./siteTranslation.js";
import { captureToken, funnelishApi } from "./funnelishApi.js";
import { loadLibrary, type StoreOffers } from "./funnelishLibrary.js";
import { readStoreLinks, refreshStoreLinks } from "./storeLinks.js";
import { buildTranslationContext } from "./translationContext.js";
import { conversionFingerprint, readSaveRecord, saveApprovedPages, type SaveRecord } from "./funnelishSave.js";
import { logWorkflowEvent } from "./workflowRun.js";
import { applyStepProducts, offersFingerprint, readProductsRecord, type ApplyInput, type ProductsRecord } from "./funnelishProducts.js";
import { openFunnelish, closeFunnelish, isLoggedIn, type FunnelishSession } from "./funnelishBrowser.js";
import {
  funnelName, funnelPath, duplicateAndConfigure, cleanStepPaths,
  readFunnelRecord, saveFunnelRecord, type FunnelRecord,
} from "./funnelishFunnel.js";

/**
 * Section 5 · Funnels. Starts by itself when the site (section 4: built and
 * translated by the prompt) is approved: duplicate the template funnel, set domain/path, clean step paths,
 * then save the six approved pages as native editable pages (editor revisions, never published)
 * and verify them in the editor and the preview. Section 5 completes only when every page is verified.
 * One Funnelish job at a time (shared browser profile), no automatic retries.
 * The only human step is the Funnelish login when the session expires.
 */
export type FunnelSetupStatus = "queued" | "running" | "needs_login" | "logging_in" | "completed" | "failed";
export interface FunnelSetupState {
  productId: string;
  status: FunnelSetupStatus;
  message: string;
  target: { name: string; path: string } | null;
  funnel: FunnelRecord | null;
  /** Pages saved into Funnelish (funil/funnelish-save.json). */
  saved?: { completedAt: string | null; approvedAt?: string; pages: { name: string; revision: string | null; ok: boolean; skipped?: string; editorUrl: string; previewUrl: string | null }[] } | null;
  logDir: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export interface FunnelSetupDeps {
  open: () => Promise<FunnelishSession>;
  close: (session: FunnelishSession) => Promise<void>;
  loggedIn: (session: FunnelishSession) => Promise<boolean>;
  /** Opens the visible window for the manual login (defaults to open). */
  openLogin?: () => Promise<FunnelishSession>;
  configure: typeof duplicateAndConfigure;
  cleanSteps: typeof cleanStepPaths;
  /** Wait for the user to finish logging in (visible window). */
  waitForLogin: (session: FunnelishSession, timeoutMs: number) => Promise<boolean>;
  /** Save the approved pages into the funnel and verify them. */
  /** The site version approved in section 4 (fingerprint and approval time). */
  approved: (id: string, paths: JobPaths) => Promise<{ fingerprint: string; approvedAt: string }>;
  savePages: (session: FunnelishSession, input: { productId: string; projectPath: string; funnelId: number; paths: JobPaths; logDir: string; log: (m: string) => void }) => Promise<SaveRecord>;
  /** Project folder and funnel name/path for the product (section 4 must be approved). */
  target: (id: string, paths: JobPaths) => Promise<{ projectPath: string; target: { name: string; path: string } }>;
  /** Offers of the parameters sheet for the Checkout/Upsell-Purchase step products (null = none). */
  offers?: (id: string, paths: JobPaths, projectPath: string, funnelId: number) => Promise<ApplyInput | null>;
  /** Set the step products (after the pages are saved). */
  setProducts?: (session: FunnelishSession, input: ApplyInput, log: (m: string) => void) => Promise<ProductsRecord>;
  /** Shopify checkout link of each bundle, looked up in the store of the market before anything is sent. */
  storeLinks?: (id: string, paths: JobPaths) => Promise<unknown>;
  /** Fingerprint of the conversion the pages would be saved with now (see conversionFingerprint). */
  converter?: (id: string, paths: JobPaths) => Promise<string>;
}

const LOGIN_TIMEOUT = 10 * 60_000;
export const defaultFunnelSetupDeps: FunnelSetupDeps = {
  open: () => openFunnelish(),
  openLogin: () => openFunnelish({ visible: true }),
  close: closeFunnelish,
  loggedIn: (session) => isLoggedIn(session.page),
  configure: duplicateAndConfigure,
  cleanSteps: cleanStepPaths,
  waitForLogin: async (session, timeoutMs) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline && session.chrome.exitCode === null) {
      await new Promise((r) => setTimeout(r, 3000));
      for (const page of session.context.pages())
        if (/app\.funnelish\.com\/funnels/.test(page.url()) && (await isLoggedIn(page).catch(() => false))) {
          await new Promise((r) => setTimeout(r, 3000)); // let cookies persist
          return true;
        }
    }
    return false;
  },
  target: (id, paths) => productTarget(id, paths),
  approved: (id, paths) => readApprovedTranslation(id, paths),
  storeLinks: (id, paths) => refreshStoreLinks(id, paths),
  converter: async (id, paths) => {
    const sale = await saleInput(id, paths);
    return conversionFingerprint(loadLibrary(paths.root), await themeColour(id, paths), sale.payments, sale.storeOffers);
  },
  offers: (id, paths, projectPath, funnelId) => offersInput(id, paths, projectPath, funnelId),
  setProducts: async (session, input, log) => applyStepProducts(funnelishApi(await captureToken(session)), input, log),
  savePages: async (session, { productId, projectPath, funnelId, paths, logDir, log }) => {
    const approved = await readApprovedTranslation(productId, paths);
    const translation = await getTranslationState(productId, paths);
    const api = funnelishApi(await captureToken(session));
    const productName = await brandName(productId, paths);
    const library = loadLibrary(paths.root);
    const brandColour = await themeColour(productId, paths);
    return saveApprovedPages(session, api, { projectPath, funnelId, approved, assets: translation?.assets ?? {}, productName, brandColour, library, ...(await saleInput(productId, paths)) }, logDir, log);
  },
};

const savedSummary = (record: SaveRecord | null): FunnelSetupState["saved"] =>
  record && {
    completedAt: record.completedAt,
    approvedAt: record.approved?.approvedAt,
    pages: Object.values(record.pages).map((p) => ({ name: p.name, revision: p.revision, ok: !!p.verification?.ok, skipped: p.skipped, editorUrl: p.editorUrl, previewUrl: p.previewUrl })),
  };

const stateFile = (id: string, paths: JobPaths) => path.join(paths.root, "data/funnels", id + ".json");
const active = new Set<string>();
let queue: Promise<unknown> = Promise.resolve();
/** Funnelish jobs run one after another: the Chrome profile can only be open once. */
function enqueue<T>(work: () => Promise<T>) {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

export async function getFunnelSetup(id: string, paths = jobPaths): Promise<FunnelSetupState | null> {
  const state: FunnelSetupState | null = await readFile(stateFile(id, paths), "utf8").then(JSON.parse, () => null);
  // A job that was running when the server stopped is not resumed silently.
  if (state && ["queued", "running", "logging_in"].includes(state.status) && !active.has(id))
    return { ...state, status: "failed", message: "Interrompido (o servidor reiniciou). Usa Retomar." };
  return state;
}

const stateWrites = new Map<string, Promise<void>>();
async function save(state: FunnelSetupState, paths: JobPaths) {
  state.updatedAt = new Date().toISOString();
  const file = stateFile(state.productId, paths);
  const contents = JSON.stringify(state, null, 2) + "\n";
  // Progress notifications are asynchronous. They must never finish writing after
  // the terminal state and make a completed job appear interrupted on the monitor.
  const pending = (stateWrites.get(file) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    await mkdir(path.dirname(file), { recursive: true });
    await atomicWrite(file, contents);
  });
  stateWrites.set(file, pending);
  try { await pending; }
  finally { if (stateWrites.get(file) === pending) stateWrites.delete(file); }
}

function brandName(id: string, paths: JobPaths): Promise<string> {
  return readFile(path.join(paths.root, "data/branding", id + ".json"), "utf8").then((t) => JSON.parse(t).brandName ?? "", () => "");
}

/** The product's theme colour, as section 4 composes it (profile colour, else the logo colour). */
async function themeColour(id: string, paths: JobPaths): Promise<string | undefined> {
  const context: any = await buildTranslationContext(id, paths).catch(() => null);
  const colour = context?.compositionProduct?.colour;
  return typeof colour === "string" && /^#[0-9a-f]{3,8}$/i.test(colour) ? colour : undefined;
}

/** Where the customer pays and, with Shopify Payments, the bundles sold on the sales page itself. */
async function saleInput(id: string, paths: JobPaths) {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  const inputs = record?.inputs, payments = paymentsOf(inputs);
  if (!inputs?.bundles?.length || payments === "stripe") return { payments, locale: inputs?.locale as string | undefined };
  const brand: any = await readFile(path.join(paths.root, "data/branding", id + ".json"), "utf8").then((t) => JSON.parse(t), () => ({}));
  const images: Record<number, string> = {};
  for (const b of brand.bundles ?? []) if (b?.quantity && b?.path) images[b.quantity] = b.path;
  const storeOffers: StoreOffers = { bundles: inputs.bundles, locale: inputs.locale, currency: inputs.currency, brand: brand.brandName ?? "", unit: inputs.bundleUnit, images,
    links: record?.projectPath ? await readStoreLinks(record.projectPath, inputs) : undefined };
  return { payments, storeOffers, locale: inputs.locale as string };
}

/** What the local Sales Page needs to show the bundles as the Shopify variant will have them. */
export async function storePreviewInput(id: string, paths: JobPaths) {
  const { payments, storeOffers } = await saleInput(id, paths), library = loadLibrary(paths.root).bundles;
  return storeOffers && library ? { payments, offers: storeOffers, library, brandColour: (await themeColour(id, paths)) ?? "" } : null;
}

/** Bundles and upsell of the parameters sheet, with the bundle photos created in Brand & Media. */
async function offersInput(id: string, paths: JobPaths, projectPath: string, funnelId: number): Promise<ApplyInput | null> {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  const inputs = record?.inputs;
  if (!inputs?.bundles?.length && !inputs?.upsell) return null;
  const brand: any = await readFile(path.join(paths.root, "data/branding", id + ".json"), "utf8").then((t) => JSON.parse(t), () => ({}));
  const media = await getMediaJob(id, paths);
  const name = brand.brandName || (media?.productName as string) || "";
  const bundleImages: Record<number, string> = {};
  for (const b of brand.bundles ?? []) if (b?.quantity && b?.path) bundleImages[b.quantity] = b.path;
  return {
    funnelId, projectPath, brand: name, locale: inputs.locale, currency: inputs.currency,
    colour: await themeColour(id, paths), bundles: inputs.bundles, upsell: inputs.upsell,
    bundleImages, master: brand.master || undefined,
  };
}

/** Step products already set for these offers (or nothing to set). */
async function productsCurrent(id: string, paths: JobPaths, projectPath: string, funnelId: number, deps: FunnelSetupDeps) {
  if (!deps.offers || !deps.setProducts) return true;
  const offers = await deps.offers(id, paths, projectPath, funnelId).catch(() => null);
  if (!offers) return true;
  const done = await readProductsRecord(projectPath);
  return Boolean(done?.completedAt && done.funnelId === funnelId && done.offers === offersFingerprint(offers));
}

async function productTarget(id: string, paths: JobPaths) {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  const media = await getMediaJob(id, paths);
  const projectPath = media?.projectPath ?? record?.projectPath;
  if (!record || !projectPath) throw Error("Produto sem pasta de projeto.");
  await readApprovedTranslation(id, paths); // section 4 must be approved
  const brand = await brandName(id, paths);
  const name = brand || (media?.productName as string) || "";
  if (!name) throw Error("Falta o nome da marca para o funil.");
  return { projectPath, target: { name: funnelName(record.inputs.locale, name), path: funnelPath(name) } };
}

/** Start (or resume) section 5 in the background. Returns the queued state. */
export async function startFunnelSetup(id: string, paths = jobPaths, deps = defaultFunnelSetupDeps) {
  if (active.has(id)) return getFunnelSetup(id, paths);
  const previous = await getFunnelSetup(id, paths);
  let resolved: Awaited<ReturnType<FunnelSetupDeps["target"]>>;
  try {
    resolved = await deps.target(id, paths);
    await deps.storeLinks?.(id, paths);
  } catch (error) {
    // Shown in the monitor with a Retomar button (an automatic start must not fail silently).
    const failed: FunnelSetupState = {
      ...(previous ?? { productId: id, target: null, funnel: null, logDir: null, startedAt: null }),
      status: "failed",
      message: "A secção 5 não começou: " + (error as Error).message,
      finishedAt: new Date().toISOString(),
      updatedAt: "",
    } as FunnelSetupState;
    await save(failed, paths);
    return failed;
  }
  const { projectPath, target } = resolved;
  const record = await readFunnelRecord(projectPath);
  const saved = await readSaveRecord(projectPath);
  // Done only for the version approved now: a new approval of the site (section 4) saves again.
  const approved = await deps.approved(id, paths).catch(() => null);
  // ...and only while the conversion is the same: a converter fix must reach saved pages too.
  const converter = deps.converter ? await deps.converter(id, paths).catch(() => null) : undefined;
  const sameConversion = converter === undefined || Boolean(saved && Object.values(saved.pages).every((p) => p.skipped || p.converter === converter));
  const current = Boolean(approved && saved?.approved.fingerprint === approved.fingerprint && saved.approved.approvedAt === approved.approvedAt) && sameConversion;
  const productsDone = record ? await productsCurrent(id, paths, projectPath, +record.funnelId, deps) : true;
  if (previous?.status === "completed" && current && productsDone) return previous;
  const state: FunnelSetupState = {
    productId: id,
    status: "queued",
    message: "Na fila do Funnelish.",
    target: record ? { name: record.name, path: record.path } : target,
    funnel: record,
    logDir: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    updatedAt: "",
  };
  if (current && productsDone && record?.configuredAt && record.stepsCleanedAt && saved?.completedAt && saved.funnelId === +record.funnelId) {
    // Already done: nothing to open in Funnelish.
    Object.assign(state, { status: "completed", finishedAt: state.startedAt, saved: savedSummary(saved), message: doneMessage(record) });
    await save(state, paths);
    return state;
  }
  active.add(id);
  await save(state, paths);
  void enqueue(() => runFunnelSetup(state, projectPath, paths, deps)).finally(() => active.delete(id));
  return state;
}

const doneMessage = (funnel: FunnelRecord) =>
  `Funil "${funnel.name}" em ${funnel.url}: páginas aprovadas gravadas e verificadas no Funnelish (por publicar).`;

async function runFunnelSetup(state: FunnelSetupState, projectPath: string, paths: JobPaths, deps: FunnelSetupDeps) {
  const event = (kind: "started" | "progress" | "completed" | "failed", message: string) =>
    logWorkflowEvent(projectPath, "finish", kind, message).catch(() => undefined);
  state.logDir = path.join(projectPath, "funil", "funnelish-log", new Date().toISOString().replace(/[:.]/g, "-"));
  await mkdir(state.logDir, { recursive: true });
  let session: FunnelishSession | null = null;
  try {
    session = await deps.open();
    if (!(await deps.loggedIn(session))) {
      state.status = "needs_login";
      state.message = "A sessão do Funnelish expirou. Usa 'Ligar ao Funnelish' para fazer login; o funil continua a seguir.";
      await save(state, paths);
      await event("progress", state.message);
      return;
    }
    state.status = "running";
    state.message = "A duplicar e configurar o funil no Funnelish…";
    await save(state, paths);
    await event("started", state.message);
    const page = session.page;
    const log = async (step: string) => {
      await page.screenshot({ path: path.join(state.logDir!, step + ".png") }).catch(() => undefined);
    };
    let funnel = state.funnel?.configuredAt ? state.funnel : null;
    if (!funnel) {
      funnel = await deps.configure(session, state.target!, log);
      await saveFunnelRecord(projectPath, funnel);
      state.funnel = funnel;
      state.message = "Funil configurado; a limpar os endereços das páginas…";
      await save(state, paths);
    }
    if (!funnel.stepsCleanedAt) {
      const steps = await deps.cleanSteps(session, funnel.funnelId, log);
      funnel = { ...funnel, steps, stepsCleanedAt: new Date().toISOString() };
      await saveFunnelRecord(projectPath, funnel);
    }
    state.funnel = funnel;
    state.message = "A gravar as páginas aprovadas no Funnelish (Save) e a verificá-las…";
    await save(state, paths);
    await event("progress", state.message);
    const record = await deps.savePages(session, {
      productId: state.productId, projectPath, funnelId: +funnel.funnelId, paths, logDir: state.logDir,
      log: (m) => {
        state.message = m;
        void save(state, paths).catch(() => undefined);
        void event("progress", m);
      },
    });
    state.saved = savedSummary(record);
    state.finishedAt = new Date().toISOString();
    if (!record.completedAt) {
      const bad = Object.values(record.pages).filter((p) => !p.skipped && !p.verification?.ok).map((p) => p.name);
      state.status = "failed";
      state.message = `Páginas gravadas, mas a verificação encontrou diferenças em: ${bad.join(", ")}. Vê funil/funnelish-save.json e as capturas; usa Retomar depois de rever.`;
      await save(state, paths);
      await event("failed", state.message);
      return;
    }
    const offers = deps.offers && deps.setProducts ? await deps.offers(state.productId, paths, projectPath, +funnel.funnelId) : null;
    let productsNote = "";
    if (offers && deps.setProducts) {
      state.message = "Páginas verificadas; a preencher os produtos dos steps Checkout e Upsell-Purchase…";
      await save(state, paths);
      await event("progress", state.message);
      const products = await deps.setProducts(session, offers, (m) => void event("progress", m));
      const steps = Object.values(products.steps);
      if (!products.completedAt) {
        state.status = "failed";
        state.message = "Páginas gravadas, mas os produtos dos steps falharam: " + steps.filter((s) => s.status === "failed").map((s) => s.message).join(" ") + " Usa Retomar.";
        await save(state, paths);
        await event("failed", state.message);
        return;
      }
      const skipped = steps.filter((s) => s.status === "skipped");
      productsNote = skipped.length ? " " + skipped.map((s) => s.message).join(" ") : " Produtos do Checkout e do Upsell-Purchase preenchidos.";
    }
    state.status = "completed";
    state.message = doneMessage(funnel) + productsNote;
    await save(state, paths);
    await event("completed", state.message);
  } catch (error) {
    if (session) await session.page.screenshot({ path: path.join(state.logDir, "erro.png") }).catch(() => undefined);
    state.status = (error as any)?.code==='FUNNELISH_LOGIN_REQUIRED' ? 'needs_login' : 'failed';
    state.finishedAt = new Date().toISOString();
    state.message = (error as Error).message.split("\n")[0] + " Screenshots em " + path.relative(projectPath, state.logDir) + ".";
    await save(state, paths);
    await event("failed", state.message);
  } finally {
    if (session) await deps.close(session);
  }
}

/** Open Chrome for the user to log in; resume section 5 afterwards. */
export async function loginFunnelish(id: string, paths = jobPaths, deps = defaultFunnelSetupDeps) {
  const state = await getFunnelSetup(id, paths);
  if (active.has(id)) throw Error("O funil já está em execução.");
  if (state?.status === "completed") return state;
  const { projectPath, target } = await deps.target(id, paths);
  const next: FunnelSetupState = {
    ...(state ?? { productId: id, target, funnel: await readFunnelRecord(projectPath), logDir: null, startedAt: null, finishedAt: null, updatedAt: "" }),
    status: "logging_in",
    message: "Abre-se uma janela do Chrome: faz login no Funnelish (até 10 minutos).",
  } as FunnelSetupState;
  active.add(id);
  await save(next, paths);
  void enqueue(async () => {
    let ok = false;
    let session: FunnelishSession | null = null;
    try {
      session = await (deps.openLogin ?? deps.open)();
      ok = (await deps.loggedIn(session)) || (await deps.waitForLogin(session, LOGIN_TIMEOUT));
    } catch {}
    finally { if (session) await deps.close(session); }
    if (!ok) {
      next.status = "needs_login";
      next.message = "Login no Funnelish não concluído. Tenta de novo.";
      await save(next, paths);
    }
    active.delete(id);
    if (ok) await startFunnelSetup(id, paths, deps);
  }).catch(() => active.delete(id));
  return next;
}

/** Wait until the product's queued work finishes (tests and scripts). */
export async function funnelSetupIdle() {
  // Login schedules the resumed job asynchronously after its own queue entry.
  // Waiting for that entry alone could return while the resumed save was starting.
  for (;;) {
    const pending = queue;
    await pending;
    await new Promise<void>(resolve => setImmediate(resolve));
    if (pending === queue && active.size === 0) return;
  }
}
