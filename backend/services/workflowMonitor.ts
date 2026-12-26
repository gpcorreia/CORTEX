import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { brandInputs, readInputs, validateInputs } from "./inputs.js";
import {
  getMediaJob,
  startDownload,
  approveMedia,
  jobPaths,
  type JobPaths,
  type MediaDependencies,
} from "./mediaJobs.js";
import {
  getBrandState,
  prepareBrand,
  skipBranding,
  selectedImages,
  saveCustomBrandName,
  normalizeBrandName,
  type BrandDependencies,
} from "./branding.js";
import { translationInfo } from "./siteTranslation.js";
import { getFunnelSetup } from "./funnelSetup.js";
import { plainProductName, readCortexLink } from "./cortexSync.js";
import { shopifyCsvInfo } from "./shopifyProductCsv.js";
import { getAdsState } from "./ads.service.js";
import { adsAccountSettings } from "../configs/ads.js";
import {readPipeline,lifecycleFor} from './workflowPipeline.js';
/** `light`: for the monitor list, without composing the site to check the translation (see translationInfo). */
export async function workflowView(id: string, paths = jobPaths, opts: { light?: boolean } = {}) {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  if (!record) return null;
  const media = await getMediaJob(id, paths),
    brand = await getBrandState(id, paths);
  let inputError = "";
  try {
    validateInputs(record.inputs);
  } catch (e) {
    inputError = (e as Error).message;
  }
  const branding = record.inputs.createBrand === true;
  const translation = await translationInfo(id, paths, opts);
  const funnelSetup = await getFunnelSetup(id, paths);
  const cortex = await readCortexLink(id, paths);
  const translationApproved = translation.state?.status === "completed" && !translation.stale && !translation.previewsChanged;
  const ads = await getAdsState(id, paths);
  const pipeline=await readPipeline(paths), lifecycle=lifecycleFor(pipeline,id,pipeline.products.find(p=>p.id===id));
  const brandInputsChanged = Boolean(
    branding &&
    brand &&
    (!brand.inputHash ||
      (!inputError &&
        createHash("sha256")
          .update(JSON.stringify(brandInputs(validateInputs(record.inputs))))
          .digest("hex") !== brand.inputHash)),
  );
  const stages = [
    {
      id: 1,
      name: "Parâmetros",
      status: inputError ? "needs_attention" : "completed",
      description: inputError || "Inputs guardados e validados.",
    },
    {
      id: 2,
      name: "Download",
      status:
        media?.inputsChanged && media.status !== "running"
          ? "ready"
          : media?.status === "running" ||
              (media?.status === "awaiting_review" && ["queued", "running"].includes(media.triage?.status ?? ""))
            ? "running"
            : media?.status === "failed"
              ? "failed"
              : media?.status === "awaiting_review"
                ? "pending_validation"
                : media?.status === "approved"
                  ? "completed"
                  : "ready",
      description:
        (media?.triage && media.triage.reviewVersion === media.reviewVersion ? media.triage.message + " " : "") +
        (media?.summary || "Download de imagens e GIFs, sem IA."),
    },
    {
      id: 3,
      name: "Brand & Media",
      status: media?.inputsChanged
        ? "blocked"
        : brandInputsChanged
          ? "ready"
          : !branding && media?.status === "approved"
            ? "skipped"
            : [
                  "awaiting_approval",
                  "awaiting_name_choice",
                  "awaiting_brand_creation",
                ].includes(brand?.status ?? "")
              ? "pending_validation"
              : [
                    "queued",
                    "generating_names",
                    "preparing",
                    "adapting",
                  ].includes(brand?.status ?? "")
                ? "running"
                : brand?.status === "completed"
                  ? "completed"
                  : brand?.status === "ready_for_media"
                    ? "ready"
                  : ["failed", "needs_attention"].includes(brand?.status ?? "")
                    ? "needs_attention"
                    : media?.status === "approved"
                      ? "ready"
                      : "blocked",
      description:
        (brandInputsChanged
          ? "Os parâmetros de branding mudaram. Valida novamente a seleção."
          : brand?.message) ||
        (branding
          ? "Criar marca e master, aprovar, depois adaptar a seleção."
          : "Sem branding: manter produto e imagens, sem IA."),
    },
    {
      id: 4,
      name: "Text Translation",
      status: translation.inputError
        ? "blocked"
        : translation.stale
          ? "ready"
          : translation.previewsChanged
            ? "pending_validation"
            : translation.state?.status === "completed"
              ? "completed"
              : translation.state?.status === "awaiting_review"
                ? "pending_validation"
                : ["queued", "running"].includes(
                      translation.state?.status ?? "",
                    )
                  ? "running"
                  : translation.state?.status === "failed"
                    ? "needs_attention"
                    : "ready",
      description:
        translation.inputError ||
        translation.state?.message ||
        "Traduzir textos e rever o site local nesta sessão.",
    },
    {
      id: 5,
      name: "Funnels",
      status: !translationApproved
        ? "blocked"
        : funnelSetup?.status === "completed" &&
            // a newer approval of the site must be saved again
            (!funnelSetup.saved?.approvedAt || funnelSetup.saved.approvedAt === translation.state?.approvedAt)
          ? "completed"
          : ["queued", "running", "logging_in"].includes(funnelSetup?.status ?? "")
            ? "running"
            : ["failed", "needs_login"].includes(funnelSetup?.status ?? "")
              ? "needs_attention"
              : "ready",
      description:
        funnelSetup?.message ||
        (translationApproved
          ? "Duplicar o funil modelo, configurar domínio, path e endereços das páginas e gravar as páginas aprovadas (sem publicar)."
          : "Começa sozinha quando o site (secção 4) for aprovado."),
    },
  ];
  stages.push({id:6,name:"Ads",status:ads?.status==="partial"?"needs_attention":ads?.status??(media?.projectPath?"ready":"blocked"),description:ads?"Geração de criativos, tradução e Excel Meta.":"Coloca os originais numerados e o Creative Strategy em ads/."});
  const status = inputError
    ? "needs_attention"
    : stages.some((s) => s.status === "running")
      ? "running"
      : stages.some((s)=>s.status==='queued')
        ? 'queued'
      : stages.some((s) => s.status === "pending_validation")
        ? "pending_validation"
        : stages.some((s) => ["failed", "needs_attention"].includes(s.status))
          ? "needs_attention"
          : stages.every((stage) => ["completed", "skipped"].includes(stage.status))
            ? "awaiting_implementation"
            : "ready";
  let selectionCount = 0;
  if (media?.projectPath)
    for (const page of ["advertorial", "content"])
      selectionCount += (
        await readdir(path.join(media.projectPath, page, "generator"), {
          withFileTypes: true,
        }).catch(() => [])
      ).filter(
        (f) => f.isFile() && /\.(webp|gif|png|jpe?g|avif)$/i.test(f.name),
      ).length;
  return {
    id,
    productName:
      record.productName ||
      media?.productName ||
      (media?.projectPath
        ? path.basename(media.projectPath)
        : `Produto ${id.slice(0, 8)}`),
    status: lifecycle?.active===false?'completed':status,
    executionStatus:status,
    active:lifecycle?.active!==false,
    lifecycle,
    stages,
    progress: Math.round(
      (stages.filter((s) => ["completed", "skipped"].includes(s.status))
        .length /
        stages.length) *
        100,
    ),
    updatedAt:
      [record.savedAt, media?.updatedAt, brand?.updatedAt, translation.state?.updatedAt, funnelSetup?.updatedAt]
        .filter((time): time is string => Boolean(time)).sort().pop() ?? record.savedAt,
    projectPath: record.projectPath ?? media?.projectPath ?? null,
    createBrand: branding,
    locale: record.inputs.locale,
    currency: record.inputs.currency,
    bundles: record.inputs.bundles ?? null,
    upsell: record.inputs.upsell ?? null,
    payments: record.inputs.payments ?? null,
    competitorCount: record.inputs.competitors?.length ?? 1,
    hasProductImage: Boolean(record.inputs.productImage),
    inputError,
    shopifyCsv: shopifyCsvInfo(record, cortex, plainProductName(brand?.brandName || record.productName || "") || "Produto sem nome"),
    brandInputsChanged,
    media: media
      ? {
          status: media.status,
          summary: media.summary,
          count: media.assets.length,
          visualCaptures: media.visualCaptures ?? [],
          limitations: media.limitations,
          inputsChanged: media.inputsChanged,
          triage: media.triage && media.triage.reviewVersion === media.reviewVersion ? media.triage : null,
        }
      : null,
    selectionCount,
    brand,
    translation,
    funnelSetup,
    cortex,
    ads,
    adsAccount: adsAccountSettings(),
  };
}
export async function listWorkflows(paths = jobPaths) {
  const files = await readdir(paths.inputsDir).catch(() => []);
  const views = await Promise.all(
    files
      .filter((n) => /^[a-f0-9]{24}\.json$/.test(n))
      .map((n) => workflowView(n.slice(0, -5), paths, { light: true })),
  );
  return views
    .filter(Boolean)
    .map((v) => ({
      id: v!.id,
      productName: v!.productName,
      status: v!.status,
      progress: v!.progress,
      updatedAt: v!.updatedAt,
      locale: v!.locale,
      createBrand: v!.createBrand,
      active:v!.active,
      lifecycle:v!.lifecycle,
      stages:v!.stages.map(s=>({id:s.id,name:s.name,status:s.status})),
      executionStatus:v!.executionStatus,
      projectPath:v!.projectPath,
      description:v!.stages.find(s=>['running','queued'].includes(s.status))?.description??v!.stages.find(s=>['pending_validation','needs_attention','failed','ready'].includes(s.status))?.description??'Execução preservada.',
      currentStep:
        v!.stages.find((s) =>
          [
            "running",
            "queued",
            "pending_validation",
            "needs_attention",
            "failed",
            "ready",
          ].includes(s.status),
        )?.name ?? "Etapas futuras",
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export async function startWorkflow(
  id: string,
  productName: string,
  paths = jobPaths,
  deps?: MediaDependencies,
) {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  if (!record) throw Error("Guarda os inputs primeiro.");
  validateInputs(record.inputs);
  const current = await getMediaJob(id, paths);
  if (current && !current.inputsChanged && current.status !== "failed")
    return workflowView(id, paths);
  await startDownload(id, paths, deps, productName);
  return workflowView(id, paths);
}
export async function validateWorkflowMedia(
  id: string,
  paths = jobPaths,
  brandDeps?: BrandDependencies,
  customBrandName?: unknown,
) {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir),
    inputs = validateInputs(record?.inputs);
  if (customBrandName !== undefined) normalizeBrandName(customBrandName);
  const media = await getMediaJob(id, paths);
  if (media?.inputsChanged)
    throw Error(
      "Os links ou o mercado mudaram. Inicia a recolha com os novos parâmetros.",
    );
  if (
    !media?.projectPath ||
    !["awaiting_review", "approved"].includes(media.status)
  )
    throw Error("Espera pelo fim do download.");
  if (["queued", "running"].includes(media.triage?.status ?? "") && media.triage?.reviewVersion === media.reviewVersion)
    throw Error("A seleção automática das imagens está em curso. Aguarda o resultado.");
  if (inputs.createBrand && !(await selectedImages(media.projectPath)).length)
    throw Error(
      "Coloca as imagens escolhidas nas pastas generator antes de validar.",
    );
  if (media.status === "awaiting_review") await approveMedia(id, paths);
  if (inputs.createBrand && customBrandName !== undefined)
    await saveCustomBrandName(id, customBrandName, paths);
  else if (inputs.createBrand) await prepareBrand(id, paths, brandDeps);
  else await skipBranding(id, paths);
  return workflowView(id, paths);
}
