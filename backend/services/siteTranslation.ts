import { atomicWrite } from "./atomicWrite.js";
import { loadTemplates } from "./templateComposition.js";
import { plannerEnabled, ensureVisualAdaptationPlan, recordApprovedAdaptation } from "./visualPlanner.js";
import { stampRunner, ownedByOtherLiveProcess, type RunnerLease } from "./runnerLease.js";
import { readFile, writeFile, mkdir, rename, stat } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { codexTask, type TokenUsage } from "./codexTask.js";
import { readInputs, validateInputs } from "./inputs.js";
import { getMediaJob, jobPaths, type JobPaths } from "./mediaJobs.js";
import { discoverMedia, originalImageUrl } from "./mediaCollector.js";
import { enqueueAiWork, isAiWorkQueued } from "./branding.js";
import { fireHook } from "./workflowHooks.js";
import { expiredDeadlines, translationQaNotes, type QaPage } from "./funnelQa.js";
import {
  readPageCaptures,
  savePageCapture,
  type CapturedPage,
  type TextBlock,
} from "./funnelCapture.js";
import {
  assetKey,
  localProjectFile,
  validateBlock,
} from "./funnelPreview.js";
import { renderComposedPage, renderFixedPage } from "./templateComposition.js";
import type { FinalPage } from "./templateComposition.js";
import { withReviewCards } from "./reviewCards.js";
import { buildTranslationContext, approvedGuaranteeTranslation } from "./translationContext.js";
import { logWorkflowEvent } from "./workflowRun.js";
import { compositionPrompt, validateCompositionPlan, type CompositionPlan } from "./compositionPlan.js";
import { ensurePageMaps, readPageMaps } from "./pageReader.js";
import { verifyPages, assertPageVerification } from './pageVerification.js';
import {localizePeople,localizeByline} from './pageMap.js';
import { applyMappedOfferPrices } from './libraryAdaptation.js';
import { applyDynamicDates, captureDate } from './dynamicDate.js';

export interface TranslationState extends RunnerLease {
  productId: string;
  status: "queued" | "running" | "awaiting_review" | "completed" | "failed";
  fingerprint: string;
  message: string;
  notes: string[];
  pages: {
    competitor: number;
    page: FinalPage;
    output: string;
  }[];
  assets: Record<string, string>;
  uniqueBlocks: number;
  translatedBlocks: number;
  cachedBlocks: number;
  usage: TokenUsage | null;
  updatedAt: string;
  approvedAt: string | null;
  previewHashes?: Record<string, string>;
  competitors?: number[];
  verification?: { status:'running'|'passed'|'failed'; checkedAt?:string };
}
export interface ApprovedTranslationVersion {
  productId: string;
  fingerprint: string;
  approvedAt: string;
  pages: TranslationState["pages"];
  previewHashes: Record<string, string>;
}
const starting = new Set<string>();
const accesses = new Map<string, Promise<unknown>>();
function locked<T>(file: string, work: () => Promise<T>): Promise<T> {
  const next = (accesses.get(file) ?? Promise.resolve())
    .catch(() => {})
    .then(work);
  accesses.set(
    file,
    next.then(
      () => {},
      () => {},
    ),
  );
  return next;
}
const sha = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const targetCountries: Record<string, string> = {
  "nl-NL": "Netherlands",
  "nl-BE": "Belgium",
  "en-GB": "United Kingdom",
  "en-US": "United States",
  "en-CA": "Canada",
  "en-AU": "Australia",
  "de-DE": "Germany",
  "de-AT": "Austria",
  "de-CH": "Switzerland",
  "fr-FR": "France",
  "fr-BE": "Belgium",
  "fr-CA": "Canada",
  "es-ES": "Spain",
  "it-IT": "Italy",
  "pt-PT": "Portugal",
  "pt-BR": "Brazil",
  "sv-SE": "Sweden",
  "da-DK": "Denmark",
  "nb-NO": "Norway",
  "fi-FI": "Finland",
  "pl-PL": "Poland",
};
const targetCityExamples: Record<string, string> = {
  "nl-NL": "Amsterdam, Rotterdam, Utrecht, Den Haag",
  "nl-BE": "Antwerpen, Gent, Leuven, Brugge",
  "en-GB": "London, Manchester, Birmingham, Leeds",
  "en-US": "New York, Chicago, Austin, Seattle",
  "en-CA": "Toronto, Vancouver, Ottawa, Calgary",
  "en-AU": "Sydney, Melbourne, Brisbane, Perth",
  "de-DE": "Berlin, Hamburg, München, Köln",
  "de-AT": "Wien, Graz, Linz, Salzburg",
  "de-CH": "Zürich, Bern, Basel, Luzern",
  "fr-FR": "Paris, Lyon, Bordeaux, Lille",
  "fr-BE": "Bruxelles, Liège, Namur, Mons",
  "fr-CA": "Montréal, Québec, Laval, Gatineau",
  "es-ES": "Madrid, Barcelona, Valencia, Sevilla",
  "it-IT": "Roma, Milano, Torino, Bologna",
  "pt-PT": "Lisboa, Porto, Braga, Coimbra",
  "pt-BR": "São Paulo, Rio de Janeiro, Curitiba, Belo Horizonte",
  "sv-SE": "Stockholm, Göteborg, Malmö, Uppsala",
  "da-DK": "København, Aarhus, Odense, Aalborg",
  "nb-NO": "Oslo, Bergen, Trondheim, Stavanger",
  "fi-FI": "Helsinki, Tampere, Turku, Oulu",
  "pl-PL": "Warszawa, Kraków, Wrocław, Gdańsk",
};
const key = (id: string) => "translation:" + id;

async function ensureCompositionPlans(
  id: string,
  ctx: Awaited<ReturnType<typeof buildTranslationContext>>,
  paths: JobPaths,
  task: typeof codexTask,
) {
  if(ctx.visualComposition)return; // The validated DOM already defines the grouping/order; no paid planner is needed.
  const directory = path.join(ctx.project, "funil", "composition");
  await mkdir(directory, { recursive: true });
  for (const competitor of [...new Set(ctx.captured.map(page => page.competitor))]) {
    const captures = ctx.captured.filter(page => page.competitor === competitor);
    const file = path.join(directory, `competitor-${competitor}.json`);
    try {
      validateCompositionPlan(JSON.parse(await readFile(file, "utf8")), captures);
      continue;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" && !(error instanceof Error)) throw error;
    }
    await mkdir(path.join(paths.root, "tmp/product-media-jobs", id, "composition"), { recursive: true });
    const response = await task(
      compositionPrompt(captures),
      path.join(paths.root, "tmp/product-media-jobs", id, "composition"),
      path.join(paths.root, "agents/references/composition-plan.schema.json"),
      false,
    );
    const rawPlan = response.result as any;
    if (!captures.some(page => page.page === "advertorial")) rawPlan.pages.advertorial = { sections: [] };
    if (!captures.some(page => page.page === "content")) rawPlan.pages.content = { sections: [] };
    const plan = validateCompositionPlan(rawPlan, captures);
    await atomicWrite(file, JSON.stringify(plan, null, 2) + "\n");
  }
}
/** Ads use the existing translation instructions and structured task adapter. */
export async function translateAdsCopy(
  root: string, cwd: string, locale: string, currency: string, brand: string,
  blocks: { id: string; source: string; kind: string; role: string }[],
  context: string, task: typeof codexTask = codexTask,
) {
  const [rules, template] = await Promise.all([
    readFile(path.join(root, "agents/references/translation-prompt.md"), "utf8"),
    readFile(path.join(root, "agents/prompts/03-translation-execution.md"), "utf8"),
  ]);
  const values: Record<string,string> = { LOCALE:locale, COUNTRY:targetCountries[locale]??locale,
    TARGET_CITIES:targetCityExamples[locale]??locale, CURRENCY:currency, BRAND:brand, RULES:rules, BLOCKS:JSON.stringify(blocks) };
  const prompt = template.replace(/\{\{([A-Z_]+)\}\}/g, (_m,k)=>values[k]??"") +
    "\nOperation context (current user requirements): " + context;
  const response = await task(prompt, cwd, path.join(root,"agents/references/site-translation.schema.json"), false);
  await atomicWrite(path.join(cwd, `ads-translation-result-${createHash("sha256").update(prompt).digest("hex")}.json`), JSON.stringify(response.result ?? null, null, 2));
  const result: unknown = response.result;
  if (!result || typeof result!=="object") throw Error("Resposta de tradução inválida.");
  const output=result as {translations?:{id:string;text:string}[];issues?:{blocking:boolean;message:string}[]};
  if(Array.isArray(output.issues)&&output.issues.some(i=>i.blocking))
    throw Error("A tradução foi bloqueada: " + output.issues.filter(i=>i.blocking).map(i=>i.message).join("; "));
  if(!Array.isArray(output.translations)||!Array.isArray(output.issues))
    throw Error("A tradução contém problemas de aplicabilidade ou resposta incompleta.");
  const translated = new Map<string,string>();
  for(const entry of output.translations) {
    if(typeof entry.id!=="string"||typeof entry.text!=="string"||!entry.text.trim()||translated.has(entry.id)||!blocks.some(b=>b.id===entry.id))throw Error("Blocos de tradução inválidos ou duplicados.");
    translated.set(entry.id,entry.text);
  }
  if(translated.size!==blocks.length)throw Error("Faltam blocos na tradução.");
  return { translated, usage:response.usage };
}
const statePath = (id: string, paths: JobPaths) => {
  if (!/^[a-f0-9]{24}$/.test(id)) throw Error("Identificador inválido.");
  return path.join(path.dirname(paths.stateDir), "translations", id + ".json");
};
async function save(state: TranslationState, paths: JobPaths) {
  state.updatedAt = new Date().toISOString();
  stampRunner(state);
  const file = statePath(state.productId, paths);
  await mkdir(path.dirname(file), { recursive: true });
  const content = JSON.stringify(state, null, 2);
  await locked(file, async () => {
    const temp = file + "." + randomUUID();
    await writeFile(temp, content);
    await rename(temp, file);
  });
  const media = await getMediaJob(state.productId, paths);
  if (media?.projectPath) {
    const event = state.status === "failed" ? "failed" : state.status === "completed" ? "completed" : state.status === "running" ? "started" : "progress";
    void logWorkflowEvent(media.projectPath, "translation", event, state.message).catch(() => undefined);
    if (state.status === "failed") void logWorkflowEvent(media.projectPath, "translation", "recovery-needed", state.message).catch(() => undefined);
  }
}
export async function getTranslationState(
  id: string,
  paths = jobPaths,
): Promise<TranslationState | null> {
  try {
    const file = statePath(id, paths);
    const state = JSON.parse(
      await locked(file, () => readFile(file, "utf8")),
    ) as TranslationState;
    if (
      ["running", "queued"].includes(state.status) &&
      !starting.has(id) &&
      !isAiWorkQueued(key(id)) &&
      !ownedByOtherLiveProcess(state)
    ) {
      state.status = "failed";
      state.message =
        "Tradução interrompida. A retoma reutiliza os blocos já traduzidos.";
      await save(state, paths);
    }
    return state;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
export async function collectMissingFunnel(
  id: string,
  paths = jobPaths,
  discover = discoverMedia,
) {
  if (starting.has(id) || isAiWorkQueued(key(id)))
    throw Error("Este workflow está ocupado.");
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir),
    inputs = validateInputs(record?.inputs),
    media = await getMediaJob(id, paths);
  if (!media?.projectPath || media.status === "running")
    throw Error("Espera pelo download.");
  starting.add(id);
  try {
    const known = await readPageCaptures(media.projectPath);
    for (const [index, competitor] of inputs.competitors.entries())
      for (const page of ["advertorial", "content"] as const) {
        const url =
          competitor[
            page === "advertorial" ? "advertorialUrl" : "salesPageUrl"
          ];
        if (!url) continue;
        if (
          known.some(
            (p) =>
              p.competitor === index + 1 &&
              p.page === page &&
              (p.capture.requestedUrl ?? p.capture.url).split("#")[0] ===
                url.split("#")[0],
          )
        )
          continue;
        const result = await discover(url);
        if (!result.capture)
          throw Error("A página não devolveu estrutura: " + url);
        await savePageCapture(media.projectPath, index + 1, page, {
          ...result.capture,
          requestedUrl: url,
        });
      }
  } finally {
    starting.delete(id);
  }
}

/**
 * Whether the translation is out of date needs the fingerprint of the composed site, and
 * composing it costs ~1–4 s per product. The monitor list asked for it for every product
 * every 5 s (26 products: ~38 s a list, 2026-12-20), so the fingerprint is kept in memory
 * and recomputed only when a file it depends on changes (parameters, download, brand,
 * translation state, profile, hero offer, captures, composition plans, templates, prompts).
 * Code changes need a server restart, which clears it.
 */
const fingerprints = new Map<string, { signature: string; fingerprint: string; inputError: string }>();
async function contextSignature(id: string, paths: JobPaths, project?: string) {
  const data = path.dirname(paths.stateDir), templates = path.join(paths.root, "funnelish-library/auditoria-templates-louvidian/Templates");
  const files = [
    path.join(paths.inputsDir, id + ".json"), path.join(paths.stateDir, id + ".json"),
    path.join(data, "branding", id + ".json"), path.join(data, "translations", id + ".json"),
    path.join(templates, "visual-components.json"), path.join(templates, "manifest.json"),
    path.join(paths.root, "agents/references/translation-prompt.md"), path.join(paths.root, "agents/prompts/03-translation-execution.md"),
  ];
  if (project)
    for (const rel of ["run/product-profile.json", "funil/hero-offer.json", "funil/composition", "funil/copy", "funil/visual-adaptation.json", "funil/visual-adaptation.planner.json", "brand"])
      files.push(path.join(project, rel));
  if (project)
    for (const c of [1, 2, 3]) for (const page of ["advertorial", "content"]) files.push(path.join(project, "funil/copy", "competitor-" + c, page, "page.json"));
  const times = await Promise.all(files.map((file) => stat(file).then((s) => s.mtimeMs + ":" + s.size, () => "-")));
  return times.join("|");
}

export async function translationInfo(id: string, paths = jobPaths, opts: { light?: boolean } = {}) {
  const state = await getTranslationState(id, paths),
    media = await getMediaJob(id, paths);
  // The list only needs the state: no captures read, no site composed, no previews hashed.
  if (opts.light) {
    const known = fingerprints.get(id);
    const stale = Boolean(state && known?.fingerprint && known.signature === (await contextSignature(id, paths, media?.projectPath ?? undefined)) && state.fingerprint !== known.fingerprint);
    return { state, capturedPages: 0, textBlocks: 0, characters: 0, inputError: known?.inputError ?? "", previewsChanged: false, stale };
  }
  const pages = media?.projectPath
    ? await readPageCaptures(media.projectPath)
    : [];
  let inputError = "",
    fingerprint = "";
  const signature = await contextSignature(id, paths, media?.projectPath ?? undefined);
  const memo = fingerprints.get(id);
  if (memo && memo.signature === signature) ({ fingerprint, inputError } = memo);
  else {
    try {
      fingerprint = (
        await buildTranslationContext(id, paths, state?.competitors)
      ).fingerprint;
    } catch (e) {
      inputError = (e as Error).message;
    }
    fingerprints.set(id, { signature, fingerprint, inputError });
  }
  let previewsChanged = false;
  if (state?.status === "completed" && media?.projectPath)
    for (const page of state.pages) {
      try {
        if (
          sha(
            await readFile(localProjectFile(media.projectPath, page.output)),
          ) !== state.previewHashes?.[page.output]
        )
          previewsChanged = true;
      } catch {
        previewsChanged = true;
      }
    }
  return {
    state,
    capturedPages: pages.length,
    textBlocks: pages.reduce((n, p) => n + p.capture.blocks.length, 0),
    characters: pages.reduce(
      (n, p) => n + p.capture.blocks.reduce((s, b) => s + b.source.length, 0),
      0,
    ),
    inputError,
    previewsChanged,
    stale: Boolean(state && fingerprint && state.fingerprint !== fingerprint),
  };
}

export async function startTranslation(
  id: string,
  paths = jobPaths,
  task: typeof codexTask = codexTask,
  competitors?: number[],
) {
  if (starting.has(id) || isAiWorkQueued(key(id)))
    throw Error("A tradução já está na fila ou em execução.");
  starting.add(id);
  try {
    let ctx = await buildTranslationContext(id, paths, competitors),
      previous = await getTranslationState(id, paths);
    // Build the agent's semantic page map before composing. The map is cached by
    // capture digest, so retries after a quota interruption resume without rereading
    // pages that were already classified.
    if (ctx.captured.length && ctx.project) {
      const inputs = validateInputs((await readInputs(paths.inputsDir, id, paths.projectsDir)).inputs);
      const maps = await ensurePageMaps({
        root: paths.root,
        id,
        project: ctx.project,
        country: targetCountries[inputs.locale] || inputs.locale,
        captured: ctx.captured,
        task,
        progress: (message) => logWorkflowEvent(ctx.project, "translation", "progress", message).catch(() => undefined),
      });
      if (maps.read) {
        await logWorkflowEvent(ctx.project, "translation", "progress", "Mapa semântico das páginas do concorrente validado.");
        ctx = await buildTranslationContext(id, paths, competitors);
      }
    }
    await ensureCompositionPlans(id, ctx, paths, task);
    // On by default (VISUAL_PLANNER=0 turns it off): adapt competitor sections into Library
    // components. Never replaces an existing plan; rejected plans are kept aside.
    if (plannerEnabled())
      await ensureVisualAdaptationPlan(paths.root, id, ctx as any, await loadTemplates(paths.root), task, () =>
        buildTranslationContext(id, paths, competitors),
      );
    ctx = await buildTranslationContext(id, paths, competitors);
    const rules = await readFile(
      path.join(paths.root, "agents/references/translation-prompt.md"),
      "utf8",
    );
    const template = await readFile(
      path.join(paths.root, "agents/prompts/03-translation-execution.md"),
      "utf8",
    );
    const cacheDir = path.join(
      paths.root,
      "tmp/product-media-jobs",
      id,
      "translation",
    );
    await mkdir(cacheDir, { recursive: true });
    const cacheFile = path.join(cacheDir, "cache.json");
    let cache: Record<string, string> = {};
    try {
      cache = JSON.parse(await readFile(cacheFile, "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const cachePrefix = sha(
      JSON.stringify({
        locale: ctx.inputs.locale,
        currency: ctx.inputs.currency,
        brand: ctx.brand?.brandName ?? "",
        rules,
        template,
      }),
    );
    const blockKey = (block: TextBlock) =>
      sha(cachePrefix + block.kind + (block.role ?? "body") + block.source);
    // Classification can improve with the new visual archive without changing
    // the text. Reuse an existing compatible body translation in that case.
    for(const page of ctx.pages)for(const block of page.capture.blocks){const next=blockKey(block),previousKey=sha(cachePrefix+block.kind+'body'+block.source);if(cache[next]===undefined&&cache[previousKey]!==undefined){validateBlock(block,cache[previousKey]);cache[next]=cache[previousKey];}}
    // Local review files may contain corrections newer than the shared cache.
    // Seed only exact source matches in the same target locale, and validate
    // their markup before reuse. No paid request is needed for these blocks.
    for(const page of ctx.pages)if(!page.fixed){try{const old=JSON.parse(await readFile(path.join(ctx.project,'funil/traducao',`competitor-${page.competitor}`,page.page+'.json'),'utf8'));if(old.locale===ctx.inputs.locale&&Array.isArray(old.blocks)){const bySource=new Map<string,string>(old.blocks.filter((b:any)=>typeof b.translation==='string').map((b:any)=>[b.source,b.translation]));for(const block of page.capture.blocks){const value=bySource.get(block.source);if(value!==undefined){validateBlock(block,value);cache[blockKey(block)]=value;}}}}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
    const unique = new Map<string, TextBlock>();
    for (const p of ctx.pages)
      for (const b of p.capture.blocks) unique.set(blockKey(b), b);
    const state: TranslationState = {
      productId: id,
      status: "queued",
      fingerprint: ctx.fingerprint,
      message: "Tradução na fila. Só os textos novos serão enviados à IA.",
      notes:
        previous?.fingerprint === ctx.fingerprint && previous.status !== "failed"
          ? previous.notes
          : [],
      pages: [],
      assets: {},
      uniqueBlocks: unique.size,
      translatedBlocks: 0,
      cachedBlocks: 0,
      usage: previous?.usage ?? null,
      updatedAt: new Date().toISOString(),
      approvedAt: null,
      competitors:
        competitors && competitors.length > 0
          ? [...new Set(competitors)].sort((a, b) => a - b)
          : undefined,
    };
    state.notes=[...new Set([...state.notes,...ctx.unmappedBrandMedia.map(s=>`Brand & Media · ${s.path}: ${s.reason}`)])];
    await save(state, paths);
    enqueueAiWork(key(id), async () => {
      try {
        state.status = "running";
        await save(state, paths);
        const pending = [...unique].filter(([k]) => cache[k] === undefined);
        state.cachedBlocks = unique.size - pending.length;
        state.translatedBlocks = state.cachedBlocks;
        // Keep each response small enough to contain one translation for every
        // requested id. A character-only limit allowed very large batches with
        // hundreds of blocks, which could produce a valid-looking but truncated
        // JSON response and leave the whole session at 0 completed blocks.
        const maxBatchChars = 8000;
        const maxBatchBlocks = 40;
        while (pending.length) {
          const batch: typeof pending = [];
          let size = 0;
          while (
            pending.length &&
            batch.length < maxBatchBlocks &&
            (size + pending[0][1].source.length <= maxBatchChars || !batch.length)
          ) {
            const item = pending.shift()!;
            batch.push(item);
            size += item[1].source.length;
          }
          state.message = `A traduzir ${batch.length} blocos. ${state.translatedBlocks}/${unique.size} concluídos; ${state.cachedBlocks} reutilizados.`;
          await save(state, paths);
          const blocks = batch.map(([k, b], i) => ({
            id: "t" + i,
            source: b.source,
            kind: b.kind,
            section: b.section,
            role: b.role ?? "body",
          }));
          const values: Record<string, string> = {
            LOCALE: ctx.inputs.locale,
            COUNTRY: targetCountries[ctx.inputs.locale] ?? ctx.inputs.locale,
            TARGET_CITIES:
              targetCityExamples[ctx.inputs.locale] ?? ctx.inputs.locale,
            CURRENCY: ctx.inputs.currency,
            BRAND: ctx.brand?.brandName ?? "Manter a marca original",
            RULES: rules,
            BLOCKS: JSON.stringify(blocks),
          };
          const prompt = template.replace(
            /\{\{([A-Z_]+)\}\}/g,
            (_m, k) => values[k] ?? "",
          );
          const response = await task(
            prompt,
            cacheDir,
            path.join(
              paths.root,
              "agents/references/site-translation.schema.json",
            ),
            false,
          );
          if (response.usage) {
            state.usage = {
              inputTokens:
                (state.usage?.inputTokens ?? 0) + response.usage.inputTokens,
              cachedInputTokens:
                (state.usage?.cachedInputTokens ?? 0) +
                response.usage.cachedInputTokens,
              outputTokens:
                (state.usage?.outputTokens ?? 0) + response.usage.outputTokens,
            };
          }
          if (
            !Array.isArray(response.result.translations) ||
            !Array.isArray(response.result.issues)
          )
            throw Error("Resposta de tradução inválida.");
          let invalid = false;
          for (const [i, [k, block]] of batch.entries()) {
            const found = response.result.translations.filter(
              (t: any) => t.id === "t" + i,
            );
            if (
              found.length !== 1 ||
              typeof found[0].text !== "string" ||
              !found[0].text.trim()
            ) {
              invalid = true;
              continue;
            }
            try {
              validateBlock(block, found[0].text);
              cache[k] = found[0].text;
              state.translatedBlocks++;
            } catch (e) {
              state.notes.push((e as Error).message);
              invalid = true;
            }
          }
          await atomicWrite(cacheFile, JSON.stringify(cache, null, 2));
          await save(state, paths);
          if (invalid)
            throw Error(
              "Há blocos incompletos ou com estrutura inválida. A retoma conserva as traduções válidas.",
            );
        }
        if (
          (
            await buildTranslationContext(id, paths, state.competitors)
          ).fingerprint !==
          state.fingerprint
        )
          throw Error("As fontes ou os parâmetros mudaram durante a tradução.");
        await makePreviews(id, ctx, state, cache, blockKey);
        const maps=ctx.visualComposition ? await readPageMaps(ctx.project) : null;
        if(maps){
          state.verification={status:'running'};state.message='A verificar conteúdo, comentários, imagens e layout antes da aprovação.';await save(state,paths);
          try{
            const report=await verifyPages({root:paths.root,project:ctx.project,id,pages:state.pages,assets:state.assets,maps,captured:ctx.captured,task,progress:async message=>{state.message=message;await save(state,paths);}});
            state.verification={status:'passed',checkedAt:report.checkedAt};
            if(report.usage)state.usage={inputTokens:(state.usage?.inputTokens||0)+report.usage.inputTokens,cachedInputTokens:(state.usage?.cachedInputTokens||0)+report.usage.cachedInputTokens,outputTokens:(state.usage?.outputTokens||0)+report.usage.outputTokens};
          }catch(error){state.verification={status:'failed'};throw error;}
        }
        state.status = "awaiting_review";
        state.message =
          "Tradução concluída. Revê as versões desktop e mobile e confirma nesta sessão.";
      } catch (e) {
        state.status = "failed";
        state.message = (e as Error).message;
      } finally {
        await save(state, paths);
        if (state.status === "failed") fireHook("translationFailed", id, paths);
      }
    });
    return state;
  } finally {
    starting.delete(id);
  }
}

async function makePreviews(
  id: string,
  ctx: Awaited<ReturnType<typeof buildTranslationContext>>,
  state: TranslationState,
  cache: Record<string, string>,
  blockKey: (block: TextBlock) => string,
) {
  const maps=await readPageMaps(ctx.project);
  const qaPages: QaPage[] = [];
  for (const p of ctx.pages) {
    Object.assign(state.assets,p.capture.localAssets??{});
    const translations = Object.fromEntries(
      p.capture.blocks.map((b) => {
        let value=localizePeople(cache[blockKey(b)]||'',maps?.people||[]);
        value=localizeByline(b.source,value,maps?.people||[]);
        // The execution reference requires the approved store guarantee. A
        // competitor's refund period must not overwrite a reviewed translation.
        value=approvedGuaranteeTranslation(b.source,value,p.capture.approvedFacts?.guaranteeDays);
        return [b.id,value];
      }),
    );
    const media: Record<string, string> = {};
    state.notes.push(...p.capture.limitations);
    for (const ref of p.capture.media) {
      if (!ref.url) continue;
      if(ref.url.startsWith("project:")) {
        const relative=ref.url.slice(8);
        try {await readFile(localProjectFile(ctx.project,relative));const key=assetKey(relative);state.assets[key]=relative;media[ref.id]=`/api/workflows/${id}/translation/assets/${key}`;}
        catch{state.notes.push(`${p.page} · ${ref.id}: asset local em falta: ${relative}`);}
        continue;
      }
      if (/logo/i.test(ref.url) && ctx.brand?.approvedAt && ctx.brand.logo) {
        const logoId=assetKey(ctx.brand.logo);state.assets[logoId]=ctx.brand.logo;
        media[ref.id]=`/api/workflows/${id}/translation/assets/${logoId}`;
        continue;
      }
      const asset = ctx.media.assets.find((a) =>
        [a.sourceUrl, ...(a.sources ?? []).map((s) => s.url)].some(
          (url) =>
            originalImageUrl(url, p.capture.url) ===
            originalImageUrl(ref.url, p.capture.url),
        ),
      );
      if (!asset) {
        if (ref.url) state.notes.push(`${p.page} · bloco ${ref.id}: imagem sem ficheiro local: ${ref.url}`);
        continue;
      }
      const selected = ctx.brand?.selection.find(
        (s) => s.hash === asset.hash || s.hash === asset.downloadedHash,
      );
      const output = selected
        ? selected.status === "completed"
          ? selected.output
          : undefined
        : asset.optimized ?? asset.original;
      if (!output) {
        state.notes.push(
          `${p.page} · bloco ${ref.id}: imagem tratada externamente ou sem resultado local: ${ref.url}`,
        );
        continue;
      }
      const file = localProjectFile(ctx.project, output);
      try {
        await readFile(file);
      } catch {
        state.notes.push(`${p.page} · bloco ${ref.id}: imagem local em falta; espaço preservado: ${output}`);
        continue;
      }
      const assetId = assetKey(output);
      state.assets[assetId] = output;
      media[ref.id] = `/api/workflows/${id}/translation/assets/${assetId}`;
    }
    const dir = path.join("funil/preview", `competitor-${p.competitor}`),
      output = path
        .join(dir, p.page + ".html")
        .split(path.sep)
        .join("/");
    await mkdir(path.join(ctx.project, dir), { recursive: true });
    let html = p.fixed?renderFixedPage(p.capture, media):renderComposedPage(p.capture, translations, ctx.inputs.locale, media);
    const map = maps?.pages[`${p.competitor}/${p.page}`];
    if (map && p.page === 'content') html = applyMappedOfferPrices(html, map, ctx.compositionProduct);
    if (p.page === 'content') html = withReviewCards(html);
    if (!p.fixed) {
      const dated = applyDynamicDates(html, ctx.inputs.locale, captureDate(p.capture.visualArchive));
      html = dated.html;
      for (const d of dated.dates) state.notes.push(`${p.page}: «${d}» era a data do dia na captura; passa a mostrar a data de cada visita.`);
    }
    try{
      const old=await readFile(path.join(ctx.project,output),'utf8');
      if(old!==html){
        const history=path.join(ctx.project,'funil/preview-history',sha(old).slice(0,20),`competitor-${p.competitor}`);
        await mkdir(history,{recursive:true});await writeFile(path.join(history,p.page+'.html'),old);
      }
    }catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    await writeFile(path.join(ctx.project, output), html);
    for (const d of expiredDeadlines(html))
      state.notes.push(`⚠ Verificação do funil · ${p.page}: contador com data fixa já terminada (${d}).`);
    if (!p.fixed) qaPages.push({ page: p.page, blocks: p.capture.blocks.map((b) => ({ id: b.id, source: b.source, translation: translations[b.id] })) });
    const translatedDir = path.join(
      ctx.project,
      "funil/traducao",
      `competitor-${p.competitor}`,
    );
    await mkdir(translatedDir, { recursive: true });
    await writeFile(
      path.join(translatedDir, p.page + ".json"),
      JSON.stringify(
        {
          locale: ctx.inputs.locale,
          url: p.capture.url,
          blocks: p.capture.blocks.map((b) => ({
            ...b,
            translation: translations[b.id],
          })),
        },
        null,
        2,
      ),
    );
    state.pages.push({ competitor: p.competitor, page: p.page, output });
  }
  state.notes.push(...translationQaNotes({ locale: ctx.inputs.locale, pages: qaPages, keep: [ctx.compositionProduct.productName, ctx.brand?.brandName ?? ""].filter(Boolean), sourceBrand: ctx.compositionProduct.sourceBrand }).map((n) => "⚠ Verificação do funil · " + n));
  state.notes = [...new Set(state.notes)];
}

export async function approveTranslation(id: string, paths = jobPaths) {
  if (starting.has(id) || isAiWorkQueued(key(id)))
    throw Error("A tradução ainda está em execução.");
  const state = await getTranslationState(id, paths),
    ctx = await buildTranslationContext(id, paths, state?.competitors);
  if (!state || state.status !== "awaiting_review" || state.fingerprint !== ctx.fingerprint)
    throw Error("Revê uma tradução atualizada antes de aprovar.");
  if(ctx.visualComposition && await readPageMaps(ctx.project))await assertPageVerification(ctx.project,state.pages);
  state.previewHashes = {};
  for (const page of state.pages)
    state.previewHashes[page.output] = sha(
      await readFile(localProjectFile(ctx.project, page.output)),
    );
  if (state.pages.length !== ctx.pages.length)
    throw Error("Faltam páginas para revisão.");
  state.status = "completed";
  state.approvedAt = new Date().toISOString();
  state.message =
    "Tradução e revisão local aprovadas.";
  await save(state, paths);
  const media = await getMediaJob(id, paths);
  if (!media?.projectPath) throw Error("Projeto do produto indisponível para aprovação.");
  await atomicWrite(
    path.join(media.projectPath, "funil", "approved-version.json"),
    JSON.stringify({
      productId: id,
      fingerprint: state.fingerprint,
      approvedAt: state.approvedAt,
      pages: state.pages,
      previewHashes: state.previewHashes,
    } satisfies ApprovedTranslationVersion, null, 2) + "\n",
  );
  // Learning never blocks an approval.
  await recordApprovedAdaptation(paths.root, media.projectPath).catch((error) =>
    logWorkflowEvent(media.projectPath!, "translation", "progress", "Aprendizagem do plano visual não guardada: " + String(error?.message || error)).catch(() => undefined),
  );
  return state;
}

export async function readApprovedTranslation(id: string, paths = jobPaths): Promise<ApprovedTranslationVersion> {
  const state = await getTranslationState(id, paths);
  if (!state || state.status !== "completed" || !state.approvedAt || !state.previewHashes)
    throw Error("A versão da tradução ainda não foi aprovada.");
  const ctx = await buildTranslationContext(id, paths, state.competitors);
  if(ctx.visualComposition && await readPageMaps(ctx.project))await assertPageVerification(ctx.project,state.pages);
  if (state.fingerprint !== ctx.fingerprint || state.pages.length !== ctx.pages.length)
    throw Error("A versão aprovada ficou desatualizada; é necessária nova revisão.");
  for (const page of state.pages) {
    const current = sha(await readFile(localProjectFile(ctx.project, page.output)));
    if (current !== state.previewHashes[page.output])
      throw Error("A versão aprovada foi alterada; é necessária nova revisão.");
  }
  return {
    productId: id,
    fingerprint: state.fingerprint,
    approvedAt: state.approvedAt,
    pages: state.pages,
    previewHashes: state.previewHashes,
  };
}
