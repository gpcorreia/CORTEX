import { atomicWrite } from "./atomicWrite.js";
import {
  mkdir,
  readdir,
  readFile,
  writeFile,
  unlink,
  lstat,
  rename,
} from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { codexTask, type TokenUsage } from "./codexTask.js";
import { createBundles, bundleTargets } from "./bundles.js";
import { brandInputs, readInputs, validateInputs } from "./inputs.js";
import { getMediaJob, jobPaths, type JobPaths } from "./mediaJobs.js";
import { imageFormat, animationInfo } from "./mediaCollector.js";
import { prepareBatchImages, importBatchAsset, translateSelectedAnimations, verifyBatch, type BatchEdit } from "./brandBatch.js";
import { adaptAnimation } from "./animation.js";
import sharp from "sharp";
import { ensureSourceBackup, rasterLogoReference } from "./mediaSources.js";
import { importGeneratedImage, convertImageToWebp } from "../tools/images.js";
import { stripMetadataFile } from "../tools/imageMetadata.js";
import { normalizeTrademarkLogo } from "../tools/logo.js";
import { readableOnWhite } from "../tools/contrast.js";
import { stampRunner, ownedByOtherLiveProcess, type RunnerLease } from "./runnerLease.js";
import { prepareProductReference, productEditPolicy } from "./productReference.js";
import { logWorkflowEvent } from "./workflowRun.js";
import { fireHook } from "./workflowHooks.js";
export interface SelectedAsset {
  path: string;
  source: string;
  /** Immutable Download provenance, retained even after a later media inventory. */
  sourceUrls?: string[];
  sourceHash?: string;
  hash: string;
  animated: boolean;
  frameCount?: number | null;
  format: string;
  action: "keep" | "translate" | "replace" | "both";
  output?: string;
  status: "pending" | "completed";
  error?: string;
  attempts?: number;
  generatedSource?: string;
}
export interface BrandState extends RunnerLease {
  productId: string;
  status:
    | "queued"
    | "generating_names"
    | "awaiting_name_choice"
    | "awaiting_brand_creation"
    | "preparing"
    | "awaiting_approval"
    | "ready_for_media"
    | "adapting"
    | "completed"
    | "needs_attention"
    | "skipped"
    | "failed";
  revision: number;
  brandName: string;
  nameOptions?: {
    id: string;
    name: string;
    kind: "product_adaptation" | "creative_related";
    reason: string;
  }[];
  selectedNameId?: string;
  nameSource?: "user" | "suggested";
  logoReference?: string;
  draftAvailable?: boolean;
  qualityWarning?: boolean;
  logo: string;
  master: string;
  bundleQuantities: number[];
  bundles: { quantity: number; path: string }[];
  selection: SelectedAsset[];
  inputHash: string;
  message: string;
  notes: string[];
  usage: TokenUsage | null;
  approvedAt: string | null;
  approvedHashes?: { logo: string; master: string };
  updatedAt: string;
}
export interface BrandDependencies {
  task: typeof codexTask;
  bundles: typeof createBundles;
  importImage?: typeof importGeneratedImage;
}
const defaults: BrandDependencies = { task: codexTask, bundles: createBundles };
export const BATCH_TIMEOUT_MINUTES = 60;
/** One hero (static + GIF with an animated circle) takes longer than a single edit. */
export const HERO_TIMEOUT_MINUTES = 30;
const queued = new Set<string>();
const requests = new Set<string>();
let working = false;
const tasks: Array<() => Promise<void>> = [];
const writes = new Map<string, Promise<void>>();
const digest = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
function stateFile(id: string, paths: JobPaths) {
  if (!/^[a-f0-9]{24}$/.test(id)) throw Error("Identificador inválido.");
  return path.join(path.dirname(paths.stateDir), "branding", id + ".json");
}
async function save(state: BrandState, paths: JobPaths) {
  state.updatedAt = new Date().toISOString();
  stampRunner(state);
  const file = stateFile(state.productId, paths);
  await mkdir(path.dirname(file), { recursive: true });
  const text = JSON.stringify(state, null, 2);
  const write = (writes.get(file) ?? Promise.resolve())
    .catch(() => {})
    .then(() => atomicWrite(file, text));
  writes.set(file, write);
  await write;
  const media = await getMediaJob(state.productId, paths);
  if (media?.projectPath) {
    const event = state.status === "failed" ? "failed" : state.status === "completed" ? "completed" : state.status === "preparing" || state.status === "adapting" ? "started" : "progress";
    void logWorkflowEvent(media.projectPath, "branding-media", event, state.message).catch(() => undefined);
    if (state.status === "failed") void logWorkflowEvent(media.projectPath, "branding-media", "recovery-needed", state.message).catch(() => undefined);
  }
}
export async function getBrandState(
  id: string,
  paths = jobPaths,
): Promise<BrandState | null> {
  const file = stateFile(id, paths);
  const reading = (writes.get(file) ?? Promise.resolve()).then(() =>
    readFile(file, "utf8"),
  );
  writes.set(
    file,
    reading.then(
      () => {},
      () => {},
    ),
  );
  try {
    const state = JSON.parse(await reading) as BrandState;
    if (
      ["queued", "generating_names", "preparing", "adapting"].includes(
        state.status,
      ) &&
      !isBrandBusy(id) &&
      !ownedByOtherLiveProcess(state)
    ) {
      state.status = "failed";
      state.message =
        "Execução de IA interrompida. Os ficheiros foram preservados.";
      await save(state, paths);
    }
    if (state.status === "failed" && !state.approvedAt && state.brandName) {
      const media = await getMediaJob(id, paths);
      state.draftAvailable = Boolean(
        media?.projectPath &&
        (await recoverableDraftFiles(media.projectPath, state.revision)),
      );
    }
    return state;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
export const isBrandBusy = (id: string) => queued.has(id) || requests.has(id);
async function draftFiles(project: string, revision: number) {
  const logo = "brand/logo.svg";
  const master = `brand/product-master-r${revision}.webp`;
  try {
    if (!(await lstat(safeFile(project, logo))).isFile()) return null;
    if (!(await lstat(safeFile(project, master))).isFile())
      return null;
    const masterBytes = await readFile(safeFile(project, master));
    if (imageFormat(masterBytes) !== "webp") return null;
    const metadata = await sharp(masterBytes).metadata();
    if (
      (metadata.width ?? 0) < 512 ||
      (metadata.height ?? 0) < 512 ||
      metadata.hasAlpha !== true
    )
      return null;
    const alpha = (await sharp(masterBytes).ensureAlpha().stats()).channels[3];
    if (alpha.min > 12 || alpha.max < 243) return null;
    return { logo, master };
  } catch {
    return null;
  }
}

async function recoverableDraftFiles(project: string, revision: number) {
  const logo = "brand/logo.svg";
  const master = `brand/product-master-r${revision}.webp`;
  try {
    if (!(await lstat(safeFile(project, logo))).isFile()) return null;
    if (!(await lstat(safeFile(project, master))).isFile()) return null;
    if (!imageFormat(await readFile(safeFile(project, master)))) return null;
    return { logo, master };
  } catch {
    return null;
  }
}

async function normalizeDraftFiles(project: string, revision: number) {
  const candidate = await recoverableDraftFiles(project, revision);
  if (!candidate) return null;
  await normalizeTrademarkLogo(safeFile(project, candidate.logo));
  const masterFile = safeFile(project, candidate.master);
  const masterBytes = await readFile(masterFile);
  if (imageFormat(masterBytes) !== "webp")
    await writeFile(
      masterFile,
      await sharp(masterBytes).webp({ lossless: true }).toBuffer(),
    );
  const normalized = await draftFiles(project, revision);
  if (!normalized)
    throw Error(
      "O product master tem de ter pelo menos 512x512 e fundo verdadeiramente transparente.",
    );
  return normalized;
}

async function manualBrandReference(project: string) {
  const brandDir = path.join(project, "brand");
  const entries = await readdir(brandDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || /^(logo(?:-r)?|product-master-r|pack-|reference-r)/.test(entry.name)) continue;
    const relative = `brand/${entry.name}`;
    try {
      const metadata = await sharp(await readFile(safeFile(project, relative))).metadata();
      if ((metadata.pages ?? 1) === 1) return relative;
    } catch {}
  }
  throw Error("Coloca uma imagem estática de referência na pasta brand antes de criar o logo e as bundles.");
}
/** Deterministic check before human approval: the funnel templates place the
 * logo on white navbars and reuse its colour behind white button text. */
async function logoContrastNote(project: string, logo: string) {
  const fills = [...(await readFile(safeFile(project, logo), "utf8")).matchAll(/(?:fill|stroke)=["'](#[a-fA-F0-9]{3,6})["']/g)].map((m) => m[1]);
  const unreadable = fills.filter((c) => !readableOnWhite(c));
  return fills.length && unreadable.length === fills.length
    ? `Atenção: o logo usa só cores sem contraste em fundo branco (${[...new Set(unreadable)].join(", ")}); ficaria invisível na navbar dos templates. Recria o branding antes de aprovar.`
    : "";
}
export async function reviewBrandDraft(id: string, paths = jobPaths) {
  return serializedAction(id, async () => {
    const state = await getBrandState(id, paths);
    const media = await getMediaJob(id, paths);
    if (
      state?.status !== "failed" ||
      state.approvedAt ||
      !state.brandName ||
      !media?.projectPath ||
      media.status !== "approved"
    )
      throw Error("Não há um rascunho disponível para revisão.");
    const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
    if (
      digest(JSON.stringify(brandInputs(validateInputs(record?.inputs)))) !== state.inputHash
    )
      throw Error("Os parâmetros mudaram. Valida novamente o branding.");
    await unchanged(media.projectPath, state.selection);
    const files = await normalizeDraftFiles(media.projectPath, state.revision);
    if (!files)
      throw Error("O logo ou o produto guardado está em falta ou é inválido.");
    Object.assign(state, files);
    if (state.bundleQuantities.length)
      state.bundles = await createBundles(
        media.projectPath,
        state.master,
        state.bundleQuantities,
        state.revision,
      );
    state.qualityWarning = false;
    const contrast = await logoContrastNote(media.projectPath, state.logo);
    if (contrast) state.notes = [...(state.notes || []), contrast];
    state.status = "awaiting_approval";
    state.message =
      "Logo, product master e bundles recuperados. Revê tudo antes de iniciar Media.";
    await save(state, paths);
    return state;
  });
}
function enqueue(id: string, fn: () => Promise<void>) {
  queued.add(id);
  tasks.push(async () => {
    try {
      await fn();
    } catch (error) {
      // A disk failure in one workflow must not break the shared queue or abort other products.
      console.error(
        "Falha ao concluir tarefa de IA:",
        (error as Error).message,
      );
    } finally {
      queued.delete(id);
    }
  });
  void drain();
}
// Translation shares the same serial AI queue as image generation.
export const enqueueAiWork = (key: string, work: () => Promise<void>) =>
  enqueue(key, work);
export const isAiWorkQueued = (key: string) => queued.has(key);
async function drain() {
  if (working) return;
  working = true;
  try {
    while (tasks.length) await tasks.shift()!();
  } finally {
    working = false;
  }
}
function addUsage(state: BrandState, usage: TokenUsage | null) {
  if (usage)
    state.usage = {
      inputTokens: (state.usage?.inputTokens ?? 0) + usage.inputTokens,
      cachedInputTokens:
        (state.usage?.cachedInputTokens ?? 0) + usage.cachedInputTokens,
      outputTokens: (state.usage?.outputTokens ?? 0) + usage.outputTokens,
    };
}
export function safeFile(project: string, relative: string) {
  const full = path.resolve(project, relative);
  if (!full.startsWith(path.resolve(project) + path.sep))
    throw Error("Caminho de ficheiro inválido.");
  return full;
}
export async function selectedImages(project: string) {
  const result: Omit<SelectedAsset, "source" | "action" | "status">[] = [];
  for (const section of ["advertorial", "content"])
    for (const entry of await readdir(
      path.join(project, section, "generator"),
      { withFileTypes: true },
    )) {
      if (!entry.isFile()) continue;
      const relative = `${section}/generator/${entry.name}`,
        bytes = await readFile(safeFile(project, relative)),
        format = imageFormat(bytes);
      if (!format) continue;
      result.push({
        path: relative,
        hash: digest(bytes),
        format,
        ...animationInfo(bytes, format),
      });
    }
  return result;
}
async function snapshot(project: string) {
  const selected = await selectedImages(project),
    result: SelectedAsset[] = [];
  let downloaded:{hash?:string;downloadedHash?:string;sourceUrl?:string;sources?:{url:string}[]}[]=[];
  try{const value=JSON.parse(await readFile(path.join(project,'content/manifest.json'),'utf8'));if(Array.isArray(value))downloaded=value;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  for (const asset of selected) {
    const section = asset.path.split("/")[0];
    const source = `${section}/copy/selected-${asset.hash.slice(0, 24)}.${asset.format}`,
      bytes = await readFile(safeFile(project, asset.path));
    try {
      await writeFile(safeFile(project, source), bytes, { flag: "wx" });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (digest(await readFile(safeFile(project, source))) !== asset.hash)
        throw Error("A cópia de segurança da seleção está em conflito.");
    }
    const origin=downloaded.find(a=>a.hash===asset.hash||a.downloadedHash===asset.hash);
    result.push({ ...asset, source, action: "keep", status: "pending",...(origin?{sourceUrls:[...new Set([origin.sourceUrl,...(origin.sources||[]).map(s=>s.url)].filter((u):u is string=>Boolean(u)))],sourceHash:origin.downloadedHash||origin.hash}:{}) });
  }
  return result;
}
async function unchanged(project: string, selection: SelectedAsset[]) {
  const current = await selectedImages(project);
  for (const asset of selection)
    if (
      asset.status !== "completed" &&
      !current.some(
        (item) => item.path === asset.path && item.hash === asset.hash,
      )
    )
      throw Error(
        "A seleção do generator mudou. Valida novamente antes de continuar.",
      );
}
export async function skipBranding(id: string, paths = jobPaths) {
  const state: BrandState = {
    productId: id,
    status: "skipped",
    revision: 0,
    brandName: "",
    logo: "",
    master: "",
    bundleQuantities: [],
    bundles: [],
    selection: [],
    inputHash: "",
    message: "Sem branding: produto e imagens mantidos, sem IA.",
    notes: [],
    usage: null,
    approvedAt: null,
    updatedAt: new Date().toISOString(),
  };
  await save(state, paths);
  fireHook("afterMedia", id, paths);
  return state;
}
async function prepareBrandPreviewInternal(
  id: string,
  quantities: unknown,
  paths = jobPaths,
  deps = defaults,
) {
  if (queued.has(id)) throw Error("Este workflow já tem uma tarefa de IA em curso.");
  const media = await getMediaJob(id, paths);
  if (!media?.projectPath || media.status !== "approved")
    throw Error("Valida primeiro a seleção de imagens.");
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  const inputs = validateInputs(record?.inputs);
  const previous = await getBrandState(id, paths);
  if (!previous?.selectedNameId || !previous.brandName)
    throw Error("Escolhe primeiro uma das três marcas propostas.");
  if (previous.inputHash !== digest(JSON.stringify(brandInputs(inputs))))
    throw Error("Os parâmetros mudaram. Pede novas opções de marca.");
  // Bundles come from the parameters sheet (user, 2026-12-20); the field in
  // Brand & Media remains only for products saved before that.
  if (inputs.bundles?.length) quantities = inputs.bundles.map((b) => b.quantity);
  if (
    !Array.isArray(quantities) ||
    !quantities.length ||
    quantities.some((n) => !Number.isInteger(n) || n < 1 || n > 12)
  )
    throw Error("Indica as quantidades das bundles (1 a 12 unidades).");
  const selection = await snapshot(media.projectPath);
  if (!selection.length)
    throw Error("Coloca imagens selecionadas nas pastas generator antes de continuar.");

  const revision = (previous.revision ?? 0) + 1;
  const state: BrandState = {
    productId: id,
    status: "queued",
    revision,
    brandName: previous.brandName,
    nameOptions: previous.nameOptions,
    selectedNameId: previous.selectedNameId,
    nameSource: previous.nameSource,
    logo: "",
    master: "",
    bundleQuantities: [...new Set<number>(quantities)],
    bundles: [],
    selection,
    inputHash: digest(JSON.stringify(brandInputs(inputs))),
    message: "A criar o logo e o product master com a marca escolhida.",
    notes: [],
    usage: previous.usage ?? null,
    approvedAt: null,
    updatedAt: new Date().toISOString(),
  };
  await save(state, paths);
  enqueue(id, async () => {
    try {
      state.status = "preparing";
      await save(state, paths);
      // The uploaded input image is the authoritative product reference.
      // Files manually placed in brand are only a fallback when no upload exists.
      // Same product without upload: a manual brand reference still wins; otherwise
      // reuse a downloaded photograph from the human selection (documented path).
      const triage = media.triage;
      const visibleProduct = new Map(
        triage?.status === "completed" && triage.reviewVersion === media.reviewVersion
          ? triage.moved.map(({ path, product }) => [path, product])
          : [],
      );
      const automatic = () =>
        prepareProductReference(
          media.projectPath!,
          revision,
          inputs,
          (media.assets ?? []).map((asset) => ({
            ...asset,
            product: visibleProduct.get(asset.original.replace(/^(advertorial|content)\/copy\//, "$1/generator/")),
          })),
          selection.map((asset) => ({ ...asset, product: visibleProduct.get(asset.path) })),
        );
      const reference = inputs.productImage
        ? await automatic()
        : inputs.sameProduct
          ? await manualBrandReference(media.projectPath!).catch(automatic)
          : await manualBrandReference(media.projectPath!);
      const logo = "brand/logo.svg";
      const master = `brand/product-master-r${revision}.webp`;
      const targets = bundleTargets(state.bundleQuantities, revision);
      await mkdir(path.dirname(safeFile(media.projectPath!, targets[0].source)), { recursive: true });
      const prompt = await renderPrompt(paths, "branding", {
        REFERENCE: safeFile(media.projectPath!, reference),
        BRAND_NAME_RULE: `Use exactly ${state.brandName}™ in the logo.`,
        SYMBOL_POLICY: inputs.symbol
          ? "Include one compact, professional product-related symbol integrated into or immediately beside the wordmark."
          : "Do not create, draw or include any icon, emblem, leaf, shape, pictogram or product-related symbol. The logo must contain only the exact brand name and a tightly attached ™.",
        REFERENCE_POLICY: inputs.productImage
          ? "The supplied REFERENCE is the user-uploaded product photograph and is the authoritative visual source. Build the master from this exact product; do not imitate or substitute any competitor product from other project images."
          : "Build the master from the supplied approved REFERENCE and preserve that exact product.",
        PRODUCT_CONTEXT: String(record?.productName ?? ""),
        LOGO_TARGET: safeFile(media.projectPath!, logo),
        MASTER_TARGET: safeFile(media.projectPath!, master),
        BUNDLE_TARGETS: JSON.stringify(targets.map(({ quantity, source }) => ({
          quantity, target: safeFile(media.projectPath!, source),
        }))),
      });
      const response = await deps.task(
        prompt,
        media.projectPath!,
        path.join(paths.root, "agents/references/branding-result.schema.json"),
        true,
      );
      addUsage(state, response.usage);
      // Os ficheiros são a fonte de verdade. Uma resposta textual imperfeita
      // não deve invalidar um logo e master que foram efetivamente criados.
      const files = await normalizeDraftFiles(media.projectPath!, revision);
      if (!files) {
        const missing: string[] = [];
        try { await readFile(safeFile(media.projectPath!, logo)); } catch { missing.push("logo.svg"); }
        try { await readFile(safeFile(media.projectPath!, master)); } catch { missing.push(`product-master-r${revision}.webp`); }
        const detail = Array.isArray(response.result?.notes)
          ? response.result.notes.filter((note: unknown) => typeof note === "string").join(" ")
          : "";
        throw Error(
          `A IA não criou ${missing.join(" e ") || "os ficheiros de branding"} no destino esperado.${detail ? ` ${detail}` : ""}`,
        );
      }
      state.logo = files.logo;
      state.master = files.master;
      state.bundles = await deps.bundles(
        media.projectPath!,
        state.master,
        state.bundleQuantities,
        state.revision,
      );
      state.notes = Array.isArray(response.result.notes) ? response.result.notes : [];
      const contrast = await logoContrastNote(media.projectPath!, logo);
      if (contrast) state.notes.push(contrast);
      state.status = "awaiting_approval";
      state.message = "Logo, product master e bundles prontos. Revê e aprova antes de iniciar Media.";
    } catch (error) {
      state.status = "failed";
      state.message = (error as Error).message;
    } finally {
      await save(state, paths);
      if (state.status === "failed") fireHook("brandFailed", id, paths);
    }
  });
  return state;
}

export async function renderPrompt(
  paths: JobPaths,
  file: string,
  values: Record<string, string>,
) {
  const template = await readFile(
    path.join(paths.root, "agents/prompts/02-brand-and-media.md"), "utf8",
  );
  const fields: Record<string, string[]> = {
    names: ["CONTEXT"],
    triage: ["CONTEXT"],
    batch: ["BRAND_NAME", "PRODUCT_POLICY", "REFERENCE", "LOGO", "MASTER", "LOCALE", "CURRENCY", "EDITS"],
    branding: ["REFERENCE", "BRAND_NAME_RULE", "SYMBOL_POLICY", "REFERENCE_POLICY", "PRODUCT_CONTEXT", "LOGO_TARGET", "MASTER_TARGET", "BUNDLE_TARGETS"],
    hero: ["BACKGROUND", "BACKGROUND_CANDIDATES", "MASTER", "LOCALE", "PRODUCT_CONTEXT", "STATIC_TARGET", "GIF_TARGET"],
    adaptation: ["PRODUCT_POLICY", "BRAND_NAME", "LOGO", "MASTER", "LOCALE", "EDITS"],
  };
  const data = Object.fromEntries(fields[file].map((key) => {
    let value: unknown = values[key];
    try { value = JSON.parse(values[key]); } catch {}
    return [key, value];
  }));
  const instructions: Record<string, string> = {
    triage: "Classify every numbered tile (#1 to TILES) in the attached contact sheets; return exactly one item per tile number. product=true when the physical product sold on these pages (PRODUCT; compare with the reference photo when one is attached) is visible in the tile at any size or angle: packshot, in use, worn, held, packaging, bundle or composed into an infographic. foreignText=true when the tile shows readable words that are not in LANGUAGE, including English, or a price in a currency other than CURRENCY, or a flag, plug, map or other national symbol of a country other than the market of LOCALE (it must be localized); ignore a brand name alone, numbers or units alone and text too small to read. People, scenes, icons, before/after photos and diagrams without the product and without such text are false/false. hero=true only for a complete photographic hero composition containing an identifiable person showing the actual product concern, the product, and before/after or circular inserts. Product-only photos, infographics, diagrams and testimonial photos are hero=false, even if a filename or URL contains hero or main-image. Classify from visible content only. reason: at most 12 words. Do not create, edit or move files.",
    names: "Suggest exactly three distinct, single-word brand names: one product adaptation and two creative related names. Do not create files or images.",
    branding: "Create the chosen transparent SVG logo at LOGO_TARGET as one clean, premium wordmark in a single coherent typeface. Obey SYMBOL_POLICY exactly for the standalone logo; never add a symbol when it forbids one, and always include the requested symbol when it requires one. Derive a coherent premium logo colour from the dominant accent colour of REFERENCE, preserving sufficient contrast. The standalone logo is displayed on white navigation bars and its colour is reused behind white button text: it must keep at least 4.5:1 contrast against #FFFFFF, so never use white, cream, pastel or other light colours for it (a light colour printed on dark packaging is not the brand colour). On the product itself, keep the packaging's original label colour whenever the logo colour would not be legible on that packaging. Write the exact brand name and place ™ tightly against the upper-right edge of the final letter: its left edge must be no more than 0.08em from the final visible glyph, optically attached to the wordmark rather than floating as a separate element, and proportionally small but legible. Include no other wording. Crop the SVG viewBox tightly around the complete wordmark and ™, plus the symbol only when requested, with small visually equal padding on every side; never leave a large transparent tail, and center the complete logo inside that final canvas. Then obey REFERENCE_POLICY and use the available image-editing capability to create one transparent product master at MASTER_TARGET from REFERENCE while preserving the exact referenced product. Never use another project image as a product substitute. Replace visible competitor branding with the approved brand name and never place ™ on product packaging, a product master, a bundle or an edited product occurrence. Use expert conversion-focused visual judgement to decide whether the standalone logo's symbol improves the product's recognition, hierarchy and premium appearance; include the symbol on the product only when it genuinely fits the packaging, otherwise use the brand name alone. If the authoritative reference product is genuinely unbranded, keep it unbranded and do not add the logo anywhere on the product. Never create HTML, browser, canvas, download or conversion helper files as a substitute for the requested product master. When a replacement is required, the product wordmark must match LOGO_TARGET's name, typeface, proportions and colour while omitting ™. Then create each requested photographic bundle at its exact BUNDLE_TARGETS target, using the finished MASTER_TARGET as the only product reference and the bundle photography rules in the shared prompt. Keep the scene consistent across quantities. These photographic bundle images are part of this same operation. Do not edit generator media, suggest names, validate results, wait for approval, or request fields other than the stated Data.",
    batch: "Edit the complete supplied EDITS selection in this single operation. Treat every EDITS path as an isolated source-to-output unit: the output for a path must derive only from that same path, and must never borrow a scene, layout, text block, product, offer or ingredient section from another edit in the batch. Read only from source and write every generated result exclusively to that edit's exact outputTarget. Never overwrite, rename, delete or otherwise modify path or source. Use LOGO and MASTER only as approved visual references, never as replacement compositions. Replace branding only when competitor branding is visibly present in that same source image; if its product is genuinely unbranded, preserve it unbranded and never add BRAND_NAME or LOGO to it. Follow PRODUCT_POLICY, translate visible source-language text to LOCALE using the Translation reference, and preserve each source's product facts, composition, dimensions, transparency and animation-frame consistency. Return keep only when an image genuinely needs no branding or text change; otherwise return that edit's outputTarget as the generated output. Do not approve, retry, create bundles, change workflow state, or communicate with the user.",
    hero: "Create the final hero outputs at STATIC_TARGET and GIF_TARGET. Follow the hero operation in the shared Brand & Media prompt exactly: choose the photographic pain-point scene from BACKGROUND and BACKGROUND_CANDIDATES (never an infographic, diagram, chart or before/after panel), and only when a candidate is already a complete competitor hero preserve that composition and replace only the competitor product/brand with MASTER and the localized brand; otherwise create the prescribed square hero on that scene with the before/after pair, the circular pain-to-relief visualization and MASTER. Never modify any supplied file, animate only the circle, preserve the people, and do not invent claims. STATIC_TARGET must be a high-quality WebP and GIF_TARGET a looping GIF no larger than 5 MB. Do not create any other files.",
    adaptation: "Edit only the supplied EDITS. Use LOGO and MASTER as visual references when needed; never create a new logo, master or bundle. Replace branding only where competitor branding is visibly present in the source; preserve genuinely unbranded products without adding any logo or brand. Preserve dimensions, transparency, product facts and animation properties. Return an actual generated output path for each completed edit.",
  };
  return template.trim() + "\nOperation: " + file + "\nInstruction: " +
    instructions[file] + "\nData: " +
    JSON.stringify(data) + (values.TRANSLATION ? "\nTranslation reference:\n" + values.TRANSLATION : "");

}

const exists = (file: string) => lstat(file).then(() => true, () => false);

/**
 * Creates the hero again on the user's request (e.g. it was built on a diagram
 * instead of a pain-point scene). Earlier hero files stay on disk; only the
 * selection entries point to the new pair. One AI call, no retries.
 */
export async function redoHero(id: string, paths = jobPaths, deps = defaults) {
  if (queued.has(id)) throw Error("Já existe uma tarefa para este workflow.");
  const state = await getBrandState(id, paths);
  const media = await getMediaJob(id, paths);
  if (!state || !media?.projectPath || state.status !== "completed")
    throw Error("O Brand & Media tem de estar concluído antes de refazer o hero.");
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  const inputs = validateInputs(record?.inputs);
  const previous = state.selection.filter((asset) => asset.generatedSource && heroPath(asset.generatedSource));
  state.selection = state.selection.filter((asset) => !previous.includes(asset));
  try {
    if (!(await ensureGeneratedHero(state, media, inputs, deps, paths, true)))
      throw Error(state.notes.at(-1) || "O hero não foi criado.");
  } catch (error) {
    state.selection.push(...previous);
    throw error;
  }
  await save(state, paths);
  return state.selection.filter((asset) => asset.generatedSource && heroPath(asset.generatedSource));
}

function heroPath(relative: string) {
  return /(?:^|[-_])(hero|main(?:[-_ ]|%20)?image)(?:[-_.]|$)/i.test(path.basename(relative));
}

/** A filename is not visual evidence: packshots are often named `hero`. */
export function hasVerifiedHero(
  selection: Pick<SelectedAsset, "path" | "status" | "generatedSource">[],
  classified: { path: string; hero?: boolean }[] = [],
) {
  return selection.some((asset) =>
    (asset.status === "completed" && !!asset.generatedSource && heroPath(asset.generatedSource)) ||
    classified.some((item) => item.path === asset.path && item.hero === true),
  );
}

async function ensureGeneratedHero(
  state: BrandState,
  media: Awaited<ReturnType<typeof getMediaJob>>,
  inputs: ReturnType<typeof validateInputs>,
  deps: BrandDependencies,
  paths: JobPaths,
  force = false,
) {
  if (!media?.projectPath) return false;
  if (!force && hasVerifiedHero(state.selection, media.triage?.moved)) {
    state.notes.push("Hero existente detetado; não foi criada uma segunda versão.");
    return false;
  }
  const background = state.selection.find((asset) => asset.path.startsWith("advertorial/"))
    ?? state.selection.find((asset) => asset.path.startsWith("content/"));
  if (!background) throw Error("Não foi possível escolher o background para o hero.");
  // Use the already branded/localized edit when it exists: the original still
  // carries the competitor brand and source-language text.
  const backgroundFile =
    background.status === "completed" && background.output && background.output !== background.path
      ? background.output
      : background.source;
  const backgroundMeta = await sharp(await readFile(safeFile(media.projectPath, backgroundFile)), { page: 0 }).metadata();
  if ((backgroundMeta.width ?? 0) < 120 || (backgroundMeta.height ?? 0) < 100) {
    state.notes.push("Hero adiado: o background selecionado não tem dimensões válidas.");
    return false;
  }
  // A new hero never overwrites an earlier one (hero-r1, hero-r1-2, ...).
  let staticTarget = `advertorial/generator/hero-r${state.revision}.webp`;
  let gifTarget = `advertorial/generator/hero-r${state.revision}.gif`;
  for (let n = 2; await exists(safeFile(media.projectPath, staticTarget)) || await exists(safeFile(media.projectPath, gifTarget)); n++) {
    staticTarget = `advertorial/generator/hero-r${state.revision}-${n}.webp`;
    gifTarget = `advertorial/generator/hero-r${state.revision}-${n}.gif`;
  }
  // The first selected image is often a diagram or a before/after panel: the
  // AI picks the person-with-the-pain-point scene among every captured photo.
  const candidates: string[] = [];
  for (const folder of ["advertorial/copy", "content/copy"])
    for (const file of await readdir(safeFile(media.projectPath, folder)).catch(() => [] as string[]))
      if (/\.(webp|png|jpe?g)$/i.test(file) && !file.startsWith("selected-"))
        candidates.push(safeFile(media.projectPath, `${folder}/${file}`));
  const prompt = await renderPrompt(paths, "hero", {
    BACKGROUND: safeFile(media.projectPath, backgroundFile),
    BACKGROUND_CANDIDATES: JSON.stringify(candidates),
    MASTER: safeFile(media.projectPath, state.master),
    LOCALE: inputs.locale,
    PRODUCT_CONTEXT: String(media.productName ?? ""),
    STATIC_TARGET: safeFile(media.projectPath, staticTarget),
    GIF_TARGET: safeFile(media.projectPath, gifTarget),
  });
  const response = await deps.task(prompt, media.projectPath, path.join(paths.root, "agents/references/hero-result.schema.json"), true, undefined, [], HERO_TIMEOUT_MINUTES);
  addUsage(state, response.usage);
  // The AI writes these two files itself: remove metadata (C2PA, EXIF, comments) before hashing.
  await stripMetadataFile(safeFile(media.projectPath, staticTarget));
  await stripMetadataFile(safeFile(media.projectPath, gifTarget));
  const staticBytes = await readFile(safeFile(media.projectPath, staticTarget));
  const gif = await readFile(safeFile(media.projectPath, gifTarget));
  if (gif.byteLength > 5 * 1024 * 1024) throw Error("O GIF do hero excede o limite de 5 MB.");
  state.notes.push(...(Array.isArray(response.result?.notes) ? response.result.notes : []));
  state.selection.push(
    { path: staticTarget, source: staticTarget, hash: digest(staticBytes), animated: false, frameCount: 1, format: "webp", action: "replace", status: "completed", generatedSource: staticTarget },
    { path: gifTarget, source: gifTarget, hash: digest(gif), animated: true, frameCount: null, format: "gif", action: "replace", status: "completed", generatedSource: gifTarget },
  );
  return true;
}

async function approveBrandBatchInternal(
  id: string,
  quantities: unknown,
  paths = jobPaths,
  deps = defaults,
  retry = false,
) {
  if (queued.has(id)) throw Error("Já existe uma tarefa para este workflow.");
  const state = await getBrandState(id, paths);
  const media = await getMediaJob(id, paths);
  if (
    !state ||
    !media?.projectPath ||
    (!retry && !["awaiting_approval", "ready_for_media"].includes(state.status)) ||
    (retry && (!state.approvedAt || !["failed", "needs_attention", "completed"].includes(state.status)))
  )
    throw Error("O branding ainda não está pronto para aprovação.");
  if (
    !Array.isArray(quantities) ||
    JSON.stringify([...new Set(quantities)]) !== JSON.stringify(state.bundleQuantities)
  )
    throw Error("As quantidades mudaram. Volta a criar o branding e as bundles.");

  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  const inputs = validateInputs(record?.inputs);
  if (digest(JSON.stringify(brandInputs(inputs))) !== state.inputHash)
    throw Error("Os parâmetros mudaram. Volta a validar o branding.");
  await unchanged(media.projectPath, state.selection);

  const artifactHashes = {
    logo: digest(await readFile(safeFile(media.projectPath, state.logo))),
    master: digest(await readFile(safeFile(media.projectPath, state.master))),
  };
  if (
    (retry || state.status === "ready_for_media") &&
    (!state.approvedHashes ||
      state.approvedHashes.logo !== artifactHashes.logo ||
      state.approvedHashes.master !== artifactHashes.master)
  )
    throw Error("O logo ou o master aprovado mudou. É necessária nova validação.");

  state.approvedHashes = artifactHashes;
  state.approvedAt ??= new Date().toISOString();
  state.status = "queued";
  state.message = retry
    ? "Retoma pedida pelo utilizador. A preparar apenas os ficheiros pendentes."
    : "Branding aprovado. A preparar uma única edição para toda a seleção.";
  await save(state, paths);

  enqueue(id, async () => {
    try {
      if (retry) for (const asset of state.selection) {
        if (asset.animated && asset.output && /-still\.webp$/i.test(asset.output)) {
          asset.status = "pending";
          delete asset.output;
          delete asset.error;
        }
      }
      state.status = "adapting";
      const pending = state.selection.filter((asset) => asset.status !== "completed");
      for (const asset of pending) {
        await ensureSourceBackup(media.projectPath!, asset);
        asset.action = "both";
        delete asset.error;
      }
      state.message = `A editar ${pending.length} ficheiro(s) selecionado(s) num único pedido de IA.`;
      await save(state, paths);

      if (!pending.length) {
        await ensureGeneratedHero(state, media, inputs, deps, paths);
        state.status = "completed";
        state.message = "Branding e imagens selecionadas concluídos.";
        await save(state, paths);
        return;
      }

      const cache = path.join(
        paths.root,
        "tmp/product-media-jobs",
        id,
        `brand-batch-r${state.revision}${retry ? `-retry-${Date.now()}` : ""}`,
      );
      // Captions of animated infographics are repainted by code in every frame. Whatever does
      // not fit (a product or brand that moves) stays in the image batch below.
      try {
        const animations = await translateSelectedAnimations({
          project: media.projectPath!, selection: pending, revision: state.revision, cache,
          locale: inputs.locale, brand: state.brandName,
          references: path.join(paths.root, "agents/references"), task: deps.task,
        });
        addUsage(state, animations.usage);
        state.notes.push(...animations.notes);
      } catch (error) {
        state.notes.push(`Legendas dos GIF: ${(error as Error).message}`);
      }
      await save(state, paths);
      const logoReference = await rasterLogoReference(
        media.projectPath!,
        state.logo,
        path.join(paths.root, "tmp/product-media-jobs", id, "references"),
      );
      const editImages = async (assets: SelectedAsset[], work: string) => {
        const prepared = await prepareBatchImages(media.projectPath!, assets, work);
        const prompt = await renderPrompt(paths, "batch", {
          BRAND_NAME: state.brandName,
          PRODUCT_POLICY: productEditPolicy(inputs),
          REFERENCE: safeFile(media.projectPath!, state.master),
          LOGO: logoReference,
          MASTER: safeFile(media.projectPath!, state.master),
          LOCALE: inputs.locale,
          CURRENCY: inputs.currency,
          EDITS: JSON.stringify(prepared.images),
          TRANSLATION: await readFile(
            path.join(paths.root, "agents/references/translation-prompt.md"),
            "utf8",
          ),
        });
        const response = await deps.task(
          prompt,
          media.projectPath!,
          path.join(paths.root, "agents/references/brand-batch.schema.json"),
          true,
          undefined,
          [],
          // One request edits the whole selection; completed batches took 6–32 min.
          BATCH_TIMEOUT_MINUTES,
        );
        addUsage(state, response.usage);
        await unchanged(media.projectPath!, state.selection);
        await writeFile(path.join(work, "result.json"), JSON.stringify(response.result, null, 2));
        if (!Array.isArray(response.result?.edits))
          throw Error("A IA não devolveu os resultados da seleção.");
        state.notes.push(...(Array.isArray(response.result.notes) ? response.result.notes : []));
        const edits = response.result.edits as BatchEdit[];
        const check = await verifyBatch(prepared, edits);
        if (check.rescued.length)
          state.notes.push(`${check.rescued.length} imagem(ns) vinham gravadas no ficheiro de outra e foram repostas por código.`);
        for (const asset of assets) {
          try {
            delete asset.error;
            const importNote = await importBatchAsset(
              media.projectPath!, asset, state.revision, work, prepared, edits, deps.importImage,
            );
            if (importNote) state.notes.push(importNote);
            await save(state, paths);
          } catch (error) {
            asset.error = (error as Error).message;
            state.notes.push(`${asset.path}: ${asset.error}`);
            await save(state, paths);
          }
        }
        // Only what came back as another picture is asked again; a refused image is not.
        return assets.filter((asset) => check.missing.some((file) => file === asset.path || file === `${asset.path}#0`));
      };
      const edited = pending.filter((asset) => asset.status !== "completed");
      const wrong = edited.length ? await editImages(edited, cache) : [];
      if (wrong.length) {
        state.message = `A repetir ${wrong.length} imagem(ns) que não correspondiam ao original.`;
        await save(state, paths);
        try {
          await editImages(wrong, `${cache}-again`);
        } catch (error) {
          state.notes.push(`Repetição: ${(error as Error).message}`);
        }
      }
      for (const asset of pending)
        if (asset.status === "completed" && asset.output && asset.output !== asset.path)
          await unlink(safeFile(media.projectPath!, asset.path)).catch(() => {});

      // The hero is one more image: its failure is noted, it never stops the product.
      try {
        await ensureGeneratedHero(state, media, inputs, deps, paths);
      } catch (error) {
        state.notes.push(`Hero por criar: ${(error as Error).message}`);
      }
      // Images that could not be edited (e.g. refused by the image safety filter) stay
      // pending and are solved at the end; the workflow continues to the translation.
      state.status = "completed";
      state.message = pendingMessage(state);
    } catch (error) {
      state.status = "failed";
      state.message = (error as Error).message;
    } finally {
      await save(state, paths);
      // The edits are done (pending images included): the translation starts by itself.
      if (state.status === "completed") fireHook("afterMedia", id, paths);
      if (state.status === "failed") fireHook("brandFailed", id, paths);
    }
  });
  return state;
}

function pendingMessage(state: BrandState) {
  const pending = state.selection.filter((asset) => asset.status !== "completed");
  return pending.length
    ? `Branding concluído. ${pending.length} imagem(ns) ficaram por editar e resolvem-se no fim: ${pending.map((asset) => asset.path).join(", ")}.`
    : "Branding e imagens selecionadas concluídos.";
}

/** A batch that stopped only because some images are pending (older rule): finish it. */
export async function finishBrandWithPending(id: string, paths = jobPaths) {
  return serializedAction(id, async () => {
    const state = await getBrandState(id, paths);
    if (state?.status !== "needs_attention" || !state.approvedAt) return state;
    state.status = "completed";
    state.message = pendingMessage(state);
    await save(state, paths);
    fireHook("afterMedia", id, paths);
    return state;
  });
}

async function serializedAction<T>(id: string, action: () => Promise<T>) {
  if (isBrandBusy(id)) throw Error("Já existe uma tarefa para este workflow.");
  requests.add(id);
  try {
    return await action();
  } finally {
    requests.delete(id);
  }
}
export async function prepareBrand(
  id: string,
  paths = jobPaths,
  deps = defaults,
  regenerateNames = false,
) {
  return serializedAction(id, () =>
    proposeNamesInternal(id, paths, deps, regenerateNames),
  );
}
async function proposeNamesInternal(
  id: string,
  paths: JobPaths,
  deps: BrandDependencies,
  regenerateNames = false,
) {
  const media = await getMediaJob(id, paths);
  if (!media?.projectPath || media.status !== "approved")
    throw Error("Valida primeiro as imagens.");
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  const inputs = validateInputs(record?.inputs);
  if (!inputs.createBrand) return skipBranding(id, paths);
  const previous = await getBrandState(id, paths);
  const inputHash = digest(JSON.stringify(brandInputs(inputs)));
  if (
    !regenerateNames &&
    ["awaiting_name_choice", "awaiting_brand_creation"].includes(previous?.status ?? "") &&
    previous!.inputHash === inputHash
  )
    // A new download or validation keeps the names (and a chosen name) already given.
    return previous;
  if (
    regenerateNames &&
    (!previous ||
      previous.approvedAt ||
      !["awaiting_name_choice", "awaiting_approval", "failed"].includes(
        previous.status,
      ))
  )
    throw Error("Só podes pedir novos nomes antes de aprovar o branding.");
  let logoReference = previous?.logo || previous?.logoReference;
  if (!logoReference) {
    const logos = (await readdir(path.join(media.projectPath, "brand"))).filter(
      (name) => name === "logo.svg",
    );
    logos.sort(
      (a, b) => Number(b.match(/\d+/)?.[0]) - Number(a.match(/\d+/)?.[0]),
    );
    if (logos[0]) logoReference = "brand/" + logos[0];
  }
  const state: BrandState = {
    productId: id,
    status: "queued",
    revision: previous?.revision ?? 0,
    brandName: "",
    nameOptions: [],
    logoReference,
    logo: "",
    master: "",
    bundleQuantities: [],
    bundles: [],
    selection: [],
    inputHash,
    message: "A preparar três opções de marca, sem gerar imagens.",
    notes: [],
    usage: previous?.usage ?? null,
    approvedAt: null,
    updatedAt: new Date().toISOString(),
  };
  await save(state, paths);
  enqueue(id, async () => {
    try {
      state.status = "generating_names";
      await save(state, paths);
      const prompt = await renderPrompt(paths, "names", {
        CONTEXT: JSON.stringify({
          product: record?.productName,
          competitors: inputs.competitors,
          locale: inputs.locale,
          rejectedNames:
            previous?.nameOptions?.map((option) => option.name) ?? [],
        }),
      });
      const response = await deps.task(
        prompt,
        media.projectPath!,
        path.join(paths.root, "agents/references/brand-names.schema.json"),
        false,
      );
      addUsage(state, response.usage);
      const options = response.result.options;
      if (
        !Array.isArray(options) ||
        options.length !== 3 ||
        options.some(
          (o: any) =>
            typeof o.name !== "string" ||
            !o.name.trim() ||
            o.name.length > 60 ||
            typeof o.reason !== "string",
        ) ||
        new Set(options.map((o: any) => o.name.trim().toLocaleLowerCase()))
          .size !== 3 ||
        options.filter((o: any) => o.kind === "product_adaptation").length !==
          1 ||
        options.filter((o: any) => o.kind === "creative_related").length !== 2
      )
        throw Error(
          "São necessárias três marcas distintas: uma adaptação e duas relacionadas com o produto.",
        );
      state.nameOptions = options.map((o: any, i: number) => ({
        id: String(i + 1),
        name: o.name.trim(),
        kind: o.kind,
        reason: o.reason,
      }));
      state.status = "awaiting_name_choice";
      state.message =
        "Escolhe uma das três marcas para aplicar às imagens selecionadas.";
    } catch (e) {
      state.status = "failed";
      state.message = (e as Error).message;
    }
    await save(state, paths);
    if (state.status === "failed") fireHook("brandFailed", id, paths);
  });
  return state;
}
export async function chooseBrandName(
  id: string,
  optionId: unknown,
  paths = jobPaths,
  deps = defaults,
) {
  return serializedAction(id, async () => {
    const state = await getBrandState(id, paths);
    if (state?.status !== "awaiting_name_choice")
      throw Error("A escolha da marca não está disponível.");
    const option = state.nameOptions?.find((o) => o.id === optionId);
    if (!option) throw Error("Escolhe uma das opções apresentadas.");
    const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
    if (
      state.inputHash !== digest(JSON.stringify(brandInputs(validateInputs(record?.inputs))))
    )
      throw Error("Os parâmetros mudaram. Pede novas opções de marca.");
    state.selectedNameId = option.id;
    state.brandName = option.name;
    state.nameSource = "suggested";
    state.status = "awaiting_brand_creation";
    state.message =
      "Marca escolhida. Indica as quantidades para criar o logo, o product master e as bundles.";
    await save(state, paths);
    return state;
  }).then((state) => { fireHook("brandNamed", id, paths); return startBrandFromParameters(id, paths, deps).then(() => state); });
}

/** With the bundles already in the parameters sheet, nothing is left to type after the
 *  name: the logo, master and bundle photos start at once (user, 2026-12-20: "o workflow
 *  correr de uma vez"). Without them, or before the images are confirmed, the button stays. */
export async function startBrandFromParameters(id: string, paths: JobPaths = jobPaths, deps: BrandDependencies = defaults) {
  try {
    const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
    const inputs = validateInputs(record?.inputs);
    const media = await getMediaJob(id, paths);
    const state = await getBrandState(id, paths);
    if (!inputs.bundles?.length || media?.status !== "approved" || state?.status !== "awaiting_brand_creation") return;
    await createBrandFromChosenName(id, paths, deps);
  } catch (error) {
    console.warn(`Branding ${id}: criação automática não iniciada: ${(error as Error).message}`);
  }
}
export function normalizeBrandName(value: unknown) {
  if (typeof value !== "string") throw Error("Escreve o nome da marca.");
  const name = value
    .normalize("NFC")
    .trim()
    .replace(/(?:\s*™)+$/u, "")
    .trim()
    .replace(/\s+/gu, " ");
  if (
    name.length < 2 ||
    name.length > 40 ||
    !/^\p{L}[\p{L}\p{M}\p{N}]*(?: \p{L}[\p{L}\p{M}\p{N}]*)?$/u.test(name)
  )
    throw Error(
      "Usa um nome de uma ou duas palavras, com 2 a 40 letras ou números. O símbolo ™ é acrescentado automaticamente.",
    );
  return name;
}

/** Persist the human's name without calling any AI adapter. Image creation is a separate action. */
export async function saveCustomBrandName(
  id: string,
  value: unknown,
  paths = jobPaths,
  deps = defaults,
) {
  return serializedAction(id, async () => {
    const name = normalizeBrandName(value),
      media = await getMediaJob(id, paths);
    if (
      !media?.projectPath ||
      media.status !== "approved" ||
      media.inputsChanged
    )
      throw Error("Valida primeiro a seleção de imagens.");
    const record = await readInputs(paths.inputsDir, id, paths.projectsDir),
      inputs = validateInputs(record?.inputs);
    if (!inputs.createBrand)
      throw Error("Este workflow não tem branding ativado.");
    const previous = await getBrandState(id, paths);
    if (previous?.approvedAt)
      throw Error(
        "A marca já foi aprovada. Não é possível alterar o nome nesta etapa.",
      );
    let logoReference = previous?.logo || previous?.logoReference;
    if (logoReference) {
      try {
        await lstat(safeFile(media.projectPath, logoReference));
      } catch {
        logoReference = undefined;
      }
    }
    if (!logoReference) {
      const logos = (await readdir(path.join(media.projectPath, "brand")))
        .filter((n) => n === "logo.svg")
        .sort(
          (a, b) => Number(b.match(/\d+/)?.[0]) - Number(a.match(/\d+/)?.[0]),
        );
      if (logos[0]) logoReference = "brand/" + logos[0];
    }
    const state: BrandState = {
      productId: id,
      status: "awaiting_brand_creation",
      revision: previous?.revision ?? 0,
      brandName: name,
      nameSource: "user",
      selectedNameId: "custom",
      nameOptions: [],
      logoReference,
      logo: "",
      master: "",
      bundleQuantities: [],
      bundles: [],
      selection: [],
      inputHash: digest(JSON.stringify(brandInputs(inputs))),
      message:
        "Nome guardado sem IA. Aplica esta marca às imagens selecionadas quando quiseres.",
      notes: [],
      usage: previous?.usage ?? null,
      approvedAt: null,
      updatedAt: new Date().toISOString(),
    };
    await save(state, paths);
    return state;
  }).then((state) => { fireHook("brandNamed", id, paths); return startBrandFromParameters(id, paths, deps).then(() => state); });
}
export async function createBrandFromChosenName(
  id: string,
  paths = jobPaths,
  deps = defaults,
  quantities?: unknown,
) {
  return serializedAction(id, async () => {
    const state = await getBrandState(id, paths);
    if (state?.status !== "awaiting_brand_creation")
      throw Error("Guarda primeiro o nome da marca.");
    return prepareBrandPreviewInternal(id, quantities, paths, deps);
  });
}

export async function resetBranding(
  id: string,
  paths = jobPaths,
) {
  return serializedAction(id, async () => {
    const media = await getMediaJob(id, paths);
    const previous = await getBrandState(id, paths);
    if (!media?.projectPath || media.status !== "approved" || !previous)
      throw Error("Não é possível reiniciar este branding sem a seleção e as opções de marca.");
    if (previous.approvedAt)
      throw Error("O branding já foi aprovado e não pode ser reiniciado nesta etapa.");
    if (previous.logo === "brand/logo.svg") {
      const currentLogo = safeFile(media.projectPath, previous.logo);
      const archivedLogo = safeFile(
        media.projectPath,
        `brand/logo-failed-r${previous.revision}.svg`,
      );
      try {
        await writeFile(archivedLogo, await readFile(currentLogo), { flag: "wx" });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      await unlink(currentLogo);
    }
    const chosenName = Boolean(previous.brandName && previous.selectedNameId);
    const state: BrandState = {
      productId: id,
      status: chosenName ? "awaiting_brand_creation" : "awaiting_name_choice",
      revision: previous.revision,
      brandName: chosenName ? previous.brandName : "",
      nameOptions: previous.nameOptions,
      ...(chosenName
        ? {
            selectedNameId: previous.selectedNameId,
            nameSource: previous.nameSource,
          }
        : {}),
      logo: "",
      master: "",
      bundleQuantities: previous.bundleQuantities,
      bundles: [],
      selection: [],
      inputHash: previous.inputHash,
      message: chosenName
        ? "Marca escolhida preservada. Confirma as quantidades e volta a criar o logo, master e bundles."
        : "Branding reiniciado. Escolhe novamente uma marca para gerar o logo e as bundles.",
      notes: [],
      usage: previous.usage,
      approvedAt: null,
      updatedAt: new Date().toISOString(),
    };
    await save(state, paths);
    return state;
  });
}
export async function approveBrand(
  id: string,
  quantities: unknown,
  paths = jobPaths,
  deps = defaults,
  retry = false,
) {
  return serializedAction(id, () =>
    approveBrandBatchInternal(id, quantities, paths, deps, retry),
  );
}
