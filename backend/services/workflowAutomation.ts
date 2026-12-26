import path from "node:path";
import { readdir, readFile } from "node:fs/promises";
import { assertWorkflowActive } from "./workflowPipeline.js";
import { approveMedia, getMediaJob, jobPaths, persistJob, type JobPaths, type MediaTriageState } from "./mediaJobs.js";
import { readInputs, validateInputs } from "./inputs.js";
import {
  approveBrand, createBrandFromChosenName, startBrandFromParameters, enqueueAiWork, finishBrandWithPending, getBrandState,
  prepareBrand, renderPrompt, resetBranding, reviewBrandDraft, selectedImages, type BrandDependencies,
} from "./branding.js";
import { classifyDownloadedMedia, moveToGenerator, triageActive, type TriageTask } from "./mediaTriage.js";
import { codexTask } from "./codexTask.js";
import { getTranslationState, startTranslation } from "./siteTranslation.js";
import { startWorkflow, validateWorkflowMedia } from "./workflowMonitor.js";
import { workflowHooks } from "./workflowHooks.js";
import { syncCortexCampaign, syncCortexProduct, type CortexRepository } from "./cortexSync.js";
import { supabaseCortex } from "./cortexRepository.js";
import { logWorkflowEvent } from "./workflowRun.js";

/**
 * The automatic path between human checkpoints:
 *   parameters saved → download → AI picks the generator images (one call) → brand names
 *   (human: name, logo, bundles) → edits → text translation (human: site approval) → …
 * Failures retry by themselves (user decision, 2026-12-19): an image that cannot be made
 * never stops the product, and a failed step runs again a limited number of times so
 * the subscription is not spent on a loop. The manual buttons stay as the fallback.
 */

// Retries are armed only by the real server (enableWorkflowAutomation); tests never wait.
let automationEnabled = false;
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const retryAttempts = new Map<string, number>();
/** Failures that cost a new AI call retry at most this many times per step. */
export const MAX_AUTO_RETRIES = 2;
const isUsageLimit = (message: string) => /usage limit|try again at/i.test(message);

/** When to try again: the time the subscription names ("try again at 5:58 PM"), else 3 min. */
export function retryDelayMs(message: string, now = new Date()) {
  const at = message.match(/try again at (\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!at) return 3 * 60_000;
  let hours = Number(at[1]);
  if (at[3]) hours = (hours % 12) + (/pm/i.test(at[3]) ? 12 : 0);
  const target = new Date(now);
  target.setHours(hours, Number(at[2]) + 2, 0, 0);
  if (target <= now) target.setDate(target.getDate() + 1);
  return target.getTime() - now.getTime();
}

/** Schedules one automatic retry; false when the limit for this step was reached. */
function scheduleRetry(key: string, message: string, run: () => Promise<unknown>, delay = retryDelayMs(message)) {
  if (!automationEnabled || retryTimers.has(key)) return false;
  // Waiting for the subscription limit costs nothing, so it does not use up the attempts.
  if (!isUsageLimit(message)) {
    const attempt = retryAttempts.get(key) ?? 0;
    if (attempt >= MAX_AUTO_RETRIES) return false;
    retryAttempts.set(key, attempt + 1);
  }
  retryTimers.set(key, setTimeout(() => {
    retryTimers.delete(key);
    Promise.resolve().then(run).catch((error) =>
      console.error(`Nova tentativa automática (${key}) falhou:`, (error as Error).message));
  }, delay));
  console.log(`Nova tentativa automática ${key} às ${new Date(Date.now() + delay).toLocaleTimeString("pt-PT")}.`);
  return true;
}

/** Brand step that failed: the cheapest way back (saved files first, AI only when needed). */
export async function retryFailedBrand(id: string, paths = jobPaths) {
  const state = await getBrandState(id, paths);
  if (state?.status !== "failed") return;
  if (state.approvedAt) return approveBrand(id, state.bundleQuantities, paths, undefined, true);
  if (state.draftAvailable) return reviewBrandDraft(id, paths);
  if (state.brandName && state.selectedNameId && state.bundleQuantities?.length) {
    await resetBranding(id, paths);
    return createBrandFromChosenName(id, paths, undefined, state.bundleQuantities);
  }
  return prepareBrand(id, paths);
}

async function onBrandFailed(id: string, paths: JobPaths) {
  const state = await getBrandState(id, paths);
  if (state?.status !== "failed") return;
  // Saved logo/master: recovered locally, no AI call, so right away.
  const local = !state.approvedAt && state.draftAvailable;
  scheduleRetry(`brand:${id}`, state.message ?? "", () => retryFailedBrand(id, paths), local ? 5_000 : undefined);
}

async function onDownloadFailed(id: string, paths: JobPaths) {
  const media = await getMediaJob(id, paths);
  if (media?.status !== "failed" || media.inputsChanged) return;
  // Downloads use no AI: one more attempt after a minute.
  scheduleRetry(`download:${id}`, media.summary ?? "", async () => {
    await assertWorkflowActive(id, paths);
    const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
    return startWorkflow(id, String(record?.productName ?? ""), paths);
  }, 60_000);
}

async function saveTriage(id: string, paths: JobPaths, triage: MediaTriageState) {
  const job = await getMediaJob(id, paths);
  if (!job) return;
  job.triage = { ...triage, updatedAt: new Date().toISOString() };
  await persistJob(job, paths);
}

export async function startDownloadAfterInputs(id: string, productName: string, paths = jobPaths) {
  const media = await getMediaJob(id, paths);
  if (media && media.status !== "failed" && !media.inputsChanged) return;
  if (media?.status === "running") return;
  await startWorkflow(id, productName, paths);
}

export async function continueAfterDownload(
  id: string,
  paths = jobPaths,
  task: TriageTask = codexTask,
  brandDeps?: BrandDependencies,
) {
  const media = await getMediaJob(id, paths);
  if (!media?.projectPath || media.status !== "awaiting_review" || media.inputsChanged) return;
  // This download was already handled (classified, failed or chosen by hand).
  // A failed automatic selection runs again (up to MAX_AUTO_RETRIES more times).
  const retryTriage = media.triage?.status === "failed" && (media.triage.attempts ?? 1) <= MAX_AUTO_RETRIES;
  if (media.triage && media.triage.reviewVersion === media.reviewVersion && !retryTriage) return;
  // A later download ("Procurar imagens em falta") still feeds the generator while the brand
  // has not taken its snapshot of the selection (that happens when the logo is created).
  // Past that point the product is beyond this step: the user continues by hand.
  const brand = await getBrandState(id, paths);
  const topUp = Boolean(
    brand && !brand.approvedAt && !brand.logo &&
    ["queued", "generating_names", "awaiting_name_choice", "awaiting_brand_creation", "failed"].includes(brand.status),
  );
  if (brand && !topUp) return;
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  const inputs = validateInputs(record?.inputs);
  // Without branding nothing is edited: confirm the downloads (then translation starts).
  if (!inputs.createBrand) return validateWorkflowMedia(id, paths, brandDeps);
  // Images already placed in generator by hand win over the automatic selection.
  if (!topUp && (await selectedImages(media.projectPath)).length) return validateWorkflowMedia(id, paths, brandDeps);

  const reviewVersion = media.reviewVersion;
  triageActive.add(id);
  const attempts = retryTriage ? (media.triage!.attempts ?? 1) + 1 : 1;
  const base = { reviewVersion, attempts, moved: [] as MediaTriageState["moved"] };
  await saveTriage(id, paths, {
    ...base,
    status: "queued",
    message: "Na fila: a IA vai escolher as imagens para o generator (produto visível ou texto noutra língua).",
    updatedAt: "",
  });
  enqueueAiWork(`triage:${id}`, async () => {
    try {
      await saveTriage(id, paths, {
        ...base,
        status: "running",
        message: "A classificar todas as imagens descarregadas numa única chamada de IA.",
        updatedAt: "",
      });
      const result = await classifyDownloadedMedia({
        project: media.projectPath!,
        cacheDir: path.join(paths.root, "tmp/product-media-jobs", id, "triage"),
        productName: record?.productName || media.productName || "",
        locale: inputs.locale,
        currency: inputs.currency,
        productImage: inputs.productImage ?? undefined,
        prompt: (context) => renderPrompt(paths, "triage", { CONTEXT: context }),
        schema: path.join(paths.root, "agents/references/media-triage.schema.json"),
        task,
      });
      // The user may have confirmed or re-downloaded meanwhile: never act on a stale download.
      const current = await getMediaJob(id, paths);
      if (current?.status !== "awaiting_review" || current.reviewVersion !== reviewVersion)
        throw Error("O download mudou durante a classificação. Nada foi movido.");
      // Confirm first so the manifest keeps every downloaded file (with its source URLs),
      // then move: section 4 finds each edit through that provenance.
      await approveMedia(id, paths);
      const moved = await moveToGenerator(media.projectPath!, result.candidates, result.verdicts);
      const counts = `${moved.filter((m) => m.product).length} com o produto, ${moved.filter((m) => m.foreignText).length} com texto por traduzir`;
      await saveTriage(id, paths, {
        reviewVersion,
        moved: moved.map(({ path, product, foreignText, hero }) => ({ path, product, foreignText, ...(hero === true ? { hero: true } : {}) })),
        usage: result.usage,
        cached: result.cached,
        status: "completed",
        message: moved.length
          ? `${moved.length} imagens movidas para o generator (${counts}) de ${result.candidates.length} analisadas.${result.cached ? " Resultado reutilizado, sem nova chamada." : ""}`
          : `Nenhuma das ${result.candidates.length} imagens mostra o produto ou tem texto por traduzir. Se quiseres editar alguma, coloca-a no generator e valida a seleção.`,
        updatedAt: "",
      });
      await logWorkflowEvent(media.projectPath!, "download", "completed", `Seleção automática: ${moved.map((m) => m.path).join(", ") || "nenhuma"}`);
      // The names are asked once; a later download only adds images.
      if (moved.length && !topUp) await prepareBrand(id, paths, brandDeps);
      // A name typed before the selection finished: with the bundles in the parameters,
      // the logo, master and bundle photos start now.
      else if (topUp) await startBrandFromParameters(id, paths, brandDeps);
    } catch (error) {
      await saveTriage(id, paths, {
        ...base,
        status: "failed",
        message: attempts <= MAX_AUTO_RETRIES && automationEnabled
          ? `Seleção automática parada: ${(error as Error).message} Nova tentativa automática dentro de minutos.`
          : `Seleção automática parada: ${(error as Error).message} Coloca as imagens no generator e valida a seleção.`,
        updatedAt: "",
      });
      if (attempts <= MAX_AUTO_RETRIES)
        scheduleRetry(`triage:${id}:${attempts}`, (error as Error).message, () => continueAfterDownload(id, paths, task, brandDeps));
    } finally {
      triageActive.delete(id);
    }
  });
}

export async function startTranslationAfterMedia(id: string, paths = jobPaths, retry = false) {
  // Only the first translation starts by itself (and its automatic resumptions after a
  // failure); regenerating pages stays a human decision.
  const state = await getTranslationState(id, paths);
  if (state && !(retry && state.status === "failed")) return;
  try {
    await startTranslation(id, paths);
  } catch (error) {
    scheduleRetry(`translation:${id}`, (error as Error).message, () => startTranslationAfterMedia(id, paths, true));
    throw error;
  }
}

async function onTranslationFailed(id: string, paths: JobPaths) {
  const state = await getTranslationState(id, paths);
  if (state?.status !== "failed") return;
  scheduleRetry(`translation:${id}`, state.message ?? "", () => startTranslationAfterMedia(id, paths, true));
}

/**
 * A server restart cuts a running download short (the work lived in that process).
 * On start, each download that was still "running" starts again from the beginning, once:
 * it is a resumption after the server stopped, not a retry of a failure (a stuck or failed
 * download ends as "failed" and stays that way until the user decides).
 */
export async function resumeInterruptedDownloads(paths = jobPaths) {
  const resumed: string[] = [];
  for (const file of await readdir(paths.stateDir).catch(() => [] as string[])) {
    const id = file.match(/^([a-f0-9]{24})\.json$/)?.[1];
    if (!id) continue;
    let raw: any;
    try {
      raw = JSON.parse(await readFile(path.join(paths.stateDir, file), "utf8"));
    } catch {
      continue;
    }
    // A download that finished under older code (or while the server was off) still gets
    // its automatic selection: continueAfterDownload skips everything already decided.
    if (raw?.status === "awaiting_review" && (!raw?.triage || raw.triage.status !== "completed")) {
      void continueAfterDownload(id, paths).catch((error) =>
        console.error(`Seleção automática de ${id} falhou:`, (error as Error).message),
      );
      continue;
    }
    if (raw?.status !== "running" || raw?.stage !== 2) continue;
    try {
      await assertWorkflowActive(id, paths);
      await startWorkflow(id, raw.productName || "", paths);
      resumed.push(id);
    } catch (error) {
      console.error(`Download de ${id} não foi retomado:`, (error as Error).message);
    }
  }
  return resumed;
}

/** Called once by the real server. Tests never call it, so they never start real work. */
/**
 * On start, brand steps that stopped before this rule (or while the server was off)
 * continue: pending-image batches finish, failed steps get their automatic retry.
 */
export async function recoverBrandsOnStart(paths = jobPaths) {
  const dir = path.join(path.dirname(paths.stateDir), "branding");
  for (const file of await readdir(dir).catch(() => [] as string[])) {
    const id = file.match(/^([a-f0-9]{24})\.json$/)?.[1];
    if (!id) continue;
    // Finished and archived products are left alone, quietly.
    if (!(await assertWorkflowActive(id, paths).then(() => true, () => false))) continue;
    try {
      const state = await getBrandState(id, paths);
      const recent = Date.now() - Date.parse(state?.updatedAt ?? "") < 48 * 3600_000;
      if (state?.status === "needs_attention" && state.approvedAt) await finishBrandWithPending(id, paths);
      else if (state?.status === "failed" && state.brandName) await onBrandFailed(id, paths);
      // Edits done but the translation never started or failed (e.g. subscription limit).
      else if (state?.status === "completed" && state.approvedAt && recent) {
        const translation = await getTranslationState(id, paths);
        if (!translation) void startTranslationAfterMedia(id, paths).catch(() => {});
        else if (translation.status === "failed") await onTranslationFailed(id, paths);
      }
    } catch (error) {
      console.error(`Recuperação do branding de ${id}:`, (error as Error).message);
    }
  }
}

/** The Cortex campaign of the market, from the Ads session's Meta file inputs (start date, daily
 *  budget, website URL = the funnel's advertorial). Market = the locale's country ("nl-NL" → NL). */
export async function campaignFromAds(id: string, paths = jobPaths, repo: CortexRepository = supabaseCortex) {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  if (!record?.projectPath) return null;
  const saved = await readFile(path.join(record.projectPath, "run", "parameters-ads.json"), "utf8").then((t) => JSON.parse(t), () => null);
  const ads = saved?.inputs;
  if (!ads?.startDate || !ads?.websiteUrl) return null;
  const market = (record.inputs.locale.split("-")[1] || record.inputs.locale).toUpperCase();
  return syncCortexCampaign(id, { market, funnelUrl: ads.websiteUrl, startDate: ads.startDate, dailyBudget: Number(ads.dailyBudget) || 0 }, repo, paths);
}

export function enableWorkflowAutomation(paths = jobPaths) {
  automationEnabled = true;
  workflowHooks.afterInputsSaved = async (id, productName) => {
    // A new workflow (no download yet) creates its Cortex product; an existing one only updates it.
    const create = !(await getMediaJob(id, paths));
    await Promise.all([startDownloadAfterInputs(id, productName, paths), syncCortexProduct(id, supabaseCortex, paths, { create })]);
  };
  workflowHooks.brandNamed = (id, p) => syncCortexProduct(id, supabaseCortex, p);
  workflowHooks.adsExported = (id, p) => campaignFromAds(id, p);
  workflowHooks.afterDownload = (id, p) => continueAfterDownload(id, p);
  // With every image edited the brand master exists: the product photo when the parameters had none.
  workflowHooks.afterMedia = (id, p) => Promise.all([startTranslationAfterMedia(id, p), syncCortexProduct(id, supabaseCortex, p)]);
  workflowHooks.brandFailed = (id, p) => onBrandFailed(id, p);
  workflowHooks.downloadFailed = (id, p) => onDownloadFailed(id, p);
  workflowHooks.translationFailed = (id, p) => onTranslationFailed(id, p);
  void recoverBrandsOnStart(paths);
  void resumeInterruptedDownloads(paths).then((ids) => {
    if (ids.length) console.log(`Downloads retomados depois do reinício: ${ids.join(", ")}`);
  });
}
