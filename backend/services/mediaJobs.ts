import { atomicWrite } from "./atomicWrite.js";
import { logWorkflowEvent } from "./workflowRun.js";
import { mkdir, readFile, writeFile, access, readdir } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { workspaceRoot, config } from "../config.js";
import { readInputs, saveInputs, validateInputs, type Inputs } from "./inputs.js";
import { convertProjectImagesToWebp } from "../tools/images.js";
import { convertProjectVideosToGifs } from "../tools/videos.js";
import { savePageCapture } from "./funnelCapture.js";
import { fireHook } from "./workflowHooks.js";
import { triageActive } from "./mediaTriage.js";
import {
  discoverMedia,
  downloadMedia,
  mediaFormat,
  animationInfo,
  originalImageUrl,
  type DownloadedMedia,
} from "./mediaCollector.js";
export interface MediaJob {
  visualCaptures?: {
    competitor: number;
    page: string;
    directory: string;
    status: string;
    visualValidated?: boolean;
    missingResources: number;
    views: Record<string, unknown>;
  }[];
  productId: string;
  productName?: string;
  stage: 2;
  phase: "download" | "review";
  status: "running" | "awaiting_review" | "approved" | "failed";
  projectPath: string | null;
  summary: string;
  limitations: string[];
  assets: DownloadedMedia[];
  reviewVersion: number;
  inputHash: string;
  downloadHash?: string;
  startedAt: string;
  updatedAt: string;
  usage: null;
  inputsChanged?: boolean;
  /** Automatic generator selection after the download (one AI call, no retries). */
  triage?: MediaTriageState;
}
export interface MediaTriageState {
  status: "queued" | "running" | "completed" | "failed";
  message: string;
  reviewVersion: number;
  moved: { path: string; product: boolean; foreignText: boolean; hero?: boolean }[];
  usage?: { inputTokens: number; cachedInputTokens: number; outputTokens: number } | null;
  cached?: boolean;
  /** Automatic attempts made for this download (the first run counts as 1). */
  attempts?: number;
  updatedAt: string;
}
export interface JobPaths {
  root: string;
  inputsDir: string;
  stateDir: string;
  projectsDir: string;
}
export const jobPaths: JobPaths = {
  root: workspaceRoot,
  inputsDir: config.dataDir,
  stateDir: path.join(workspaceRoot, "data/workflows"),
  projectsDir: path.join(workspaceRoot, "projects"),
};
/** One page normally takes 1–4 minutes; past this it is stuck, never "slow". */
export const DISCOVER_TIMEOUT_MINUTES = 15;
export class StuckPageError extends Error {}
function withinMinutes<T>(work: Promise<T>, minutes: number, message: string) {
  let timer: NodeJS.Timeout;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new StuckPageError(message)), minutes * 60_000);
    }),
  ]).finally(() => clearTimeout(timer));
}
const active = new Set<string>(),
  writes = new Map<string, Promise<void>>();
const validateId = (id: string) => {
  if (!/^[a-f0-9]{24}$/.test(id)) throw new Error("Identificador inválido.");
};
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const downloadHash = (inputs: Inputs) =>
  hash({ competitors: inputs.competitors, locale: inputs.locale });
export async function persistJob(job: MediaJob, paths = jobPaths) {
  await mkdir(paths.stateDir, { recursive: true });
  job.updatedAt = new Date().toISOString();
  const file = path.join(paths.stateDir, job.productId + ".json"),
    content = JSON.stringify(job, null, 2);
  const pending = (writes.get(file) ?? Promise.resolve())
    .catch(() => {})
    .then(() => atomicWrite(file, content));
  writes.set(file, pending);
  await pending;
  if (job.projectPath) {
    await logWorkflowEvent(
      job.projectPath,
      "download",
      job.status === "failed"
        ? "failed"
        : job.status === "awaiting_review" || job.status === "approved"
          ? "completed"
          : "progress",
      job.summary,
    );
  }
}
export async function getMediaJob(
  id: string,
  paths = jobPaths,
): Promise<MediaJob | null> {
  validateId(id);
  const file = path.join(paths.stateDir, id + ".json");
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
    const job = JSON.parse(await reading) as MediaJob;
    if (job.status === "running" && !active.has(id)) {
      job.status = "failed";
      job.summary = "Recolha interrompida. Podes tentar novamente.";
      await persistJob(job, paths);
    }
    if (["queued", "running"].includes(job.triage?.status ?? "") && !triageActive.has(id)) {
      job.triage!.status = "failed";
      job.triage!.message = "Seleção automática interrompida (o servidor reiniciou). Coloca as imagens no generator e valida a seleção.";
      await persistJob(job, paths);
    }
    const saved = await readInputs(paths.inputsDir, id, paths.projectsDir);
    try {
      if (saved) {
        const inputs = validateInputs(saved.inputs);
        job.inputsChanged = job.downloadHash
          ? downloadHash(inputs) !== job.downloadHash
          : hash(inputs) !== job.inputHash &&
            hash({ ...inputs, productImage: null }) !== job.inputHash;
      } else job.inputsChanged = false;
    } catch {
      job.inputsChanged = true;
    }
    return job;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
export interface MediaDependencies {
  discover: typeof discoverMedia;
  download: typeof downloadMedia;
}
const dependencies: MediaDependencies = {
  discover: discoverMedia,
  download: downloadMedia,
};
export async function startDownload(
  id: string,
  paths = jobPaths,
  deps = dependencies,
  productName = "",
  rescan = false,
) {
  validateId(id);
  if (active.has(id))
    throw new Error("Este produto já tem uma recolha em curso.");
  if (active.size >= config.maxConcurrentDownloads)
    throw new Error(
      `Já existem ${config.maxConcurrentDownloads} downloads em curso. Aguarda uma vaga.`,
    );
  active.add(id);
  try {
    const previous = await getMediaJob(id, paths);
    let record = await readInputs(paths.inputsDir, id, paths.projectsDir);
    if (!record) throw new Error("Guarda os inputs.");
    const inputs = validateInputs(record.inputs);
    if (
      previous &&
      previous.status !== "failed" &&
      previous.inputHash === hash(inputs) &&
      !rescan
    )
      throw new Error(
        "As imagens já foram descarregadas. Revê as pastas e confirma o OK.",
      );
    // Compatibility for old records: use the same Stage 1 preparation, never a separate scaffold.
    if (!record.projectPath) record = await saveInputs(paths.inputsDir,id,inputs,productName||record.productName,paths.projectsDir);
    if(typeof record.projectPath!=='string')throw Error('Guarda os parâmetros para preparar a pasta do produto.');
    const job: MediaJob & {projectPath:string} = {
      productId: id,
      productName: productName || record.productName,
      stage: 2,
      phase: "download",
      status: "running",
      projectPath: record.projectPath,
      summary: "A identificar imagens e GIFs. Sem IA.",
      limitations: [],
      assets: [],
      visualCaptures: [],
      reviewVersion: 0,
      inputHash: hash(inputs),
      downloadHash: downloadHash(inputs),
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      usage: null,
    };
    await persistJob(job, paths);
    void (async () => {
      try {
        await logWorkflowEvent(
          job.projectPath,
          "download",
          "started",
          "Download iniciado.",
        );
        if (previous?.projectPath === job.projectPath) {
          for (const asset of previous.assets) {
            try {
              await access(path.join(job.projectPath, asset.original));
              job.assets.push(asset);
            } catch {}
          }
        }
        const currentCollection = new Set<string>();
        for (const [index, competitor] of inputs.competitors.entries()) {
          for (const [role, url] of [
            ["advertorial", competitor.advertorialUrl],
            ["content", competitor.salesPageUrl],
          ] as const) {
            if (!url) continue;
            job.summary = `Concorrente ${index + 1}/${inputs.competitors.length} · ${role === "content" ? "Sales Page" : "Advertorial"}`;
            await persistJob(job, paths);
            try {
              const archiveDirectory = path.join(
                job.projectPath,
                "funil/original-captures",
                `competitor-${index + 1}`,
                role,
                new Date().toISOString().replace(/[:.]/g, "-") +
                  "-" +
                  randomUUID().slice(0, 8),
              );
              const page = await withinMinutes(
                deps.discover(url, { archiveDirectory }),
                DISCOVER_TIMEOUT_MINUTES,
                `A análise da ${role === "content" ? "sales page" : "advertorial"} do concorrente ${index + 1} excedeu ${DISCOVER_TIMEOUT_MINUTES} minutos e foi parada. Inicia o download de novo; se repetir, a página tem algo que encrava a captura.`,
              );
              if (page.visual) {
                job.visualCaptures!.push({
                  competitor: index + 1,
                  page: role,
                  directory: path
                    .relative(job.projectPath, archiveDirectory)
                    .replaceAll("\\", "/"),
                  status: page.visual.status,
                  visualValidated: page.visual.visualValidated,
                  missingResources: page.visual.resources.filter((r) => r.error)
                    .length,
                  views: page.visual.views,
                });
                job.limitations.push(...page.visual.limitations);
              }
              if (page.capture)
                await savePageCapture(job.projectPath, index + 1, role, {
                  ...page.capture,
                  requestedUrl: url,
                });
              if (page.captureError)
                job.limitations.push(
                  `Concorrente ${index + 1}, estrutura ${role}: ${page.captureError}`,
                );
              const result = await deps.download(
                job.projectPath,
                role,
                page.assets,
                (text) => {
                  job.summary = text;
                },
                page.visual
                  ? ((async (input, init) => {
                      const target = String(input);
                      const resource = page.visual!.resources.find(
                        (r) =>
                          !r.error && originalImageUrl(r.url, url) === target,
                      );
                      if (resource) {
                        const bytes = await readFile(
                          path.join(archiveDirectory, resource.file),
                        );
                        return new Response(new Uint8Array(bytes), {
                          headers: {
                            "content-type":
                              resource.mime || "application/octet-stream",
                          },
                        });
                      }
                      return fetch(input, init);
                    }) as typeof fetch)
                  : undefined,
              );
              for (const asset of result.assets) {
                if (
                  !previous?.assets.some(
                    (old) =>
                      old.original === asset.original &&
                      old.hash === asset.hash,
                  )
                )
                  currentCollection.add(asset.original);
                const source = { competitor: index + 1, url: asset.sourceUrl };
                const existing = job.assets.find((a) => a.id === asset.id);
                if (existing) {
                  Object.assign(existing, {
                    original: asset.original,
                    animated: asset.animated,
                    frameCount: asset.frameCount,
                  });
                  if (
                    !existing.sources?.some(
                      (s) =>
                        s.competitor === source.competitor &&
                        s.url === source.url,
                    )
                  )
                    existing.sources = [...(existing.sources ?? []), source];
                } else
                  job.assets.push({
                    ...asset,
                    competitor: index + 1,
                    sources: [source],
                  });
              }
              job.limitations.push(
                ...result.failures.map((f) => `Concorrente ${index + 1}: ${f}`),
              );
            } catch (e) {
              // A stuck page fails the whole download: continuing would hand the AI an
              // incomplete selection without anyone noticing.
              if (e instanceof StuckPageError) throw e;
              job.limitations.push(
                `Concorrente ${index + 1}, ${role}: ${(e as Error).message}`,
              );
            }
            await persistJob(job, paths);
          }
        }
        job.summary =
          "Download concluído. A converter imagens estáticas para WebP e vídeos para GIF localmente, sem IA.";
        await persistJob(job, paths);
        const videoConversion = await convertProjectVideosToGifs(
          job.projectPath,
          job.assets.filter((a) => currentCollection.has(a.original)),
        );
        for (const asset of job.assets) {
          const converted = videoConversion.converted.find(
            (item) => item.source === asset.original,
          );
          if (converted)
            Object.assign(asset, {
              original: converted.output,
              downloadedOriginal: converted.archivedOriginal,
              downloadedHash: converted.sourceHash,
              hash: converted.hash,
              format: "gif",
              width: converted.width,
              height: converted.height,
              animated: true,
              frameCount: converted.frameCount,
            });
        }
        job.limitations.push(
          ...videoConversion.failures.map(
            (message) => "Conversão vídeo/GIF: " + message,
          ),
        );
        const conversion = await convertProjectImagesToWebp(job.projectPath, [
          ...currentCollection,
        ]);
        for (const asset of job.assets) {
          const converted = conversion.converted.find(
            (item) => item.source === asset.original,
          );
          if (converted)
            Object.assign(asset, {
              original: converted.output,
              downloadedOriginal: converted.archivedOriginal,
              downloadedHash: converted.sourceHash,
              hash: converted.hash,
              format: "webp",
              width: converted.width,
              height: converted.height,
            });
        }
        job.limitations.push(
          ...conversion.failures.map((message) => "Conversão WebP: " + message),
        );
        await writeFile(
          path.join(job.projectPath, "content/manifest.json"),
          JSON.stringify(job.assets, null, 2),
        );
        job.phase = "review";
        job.status = "awaiting_review";
        job.reviewVersion = (previous?.reviewVersion ?? 0) + 1;
        job.summary = `${job.assets.length} ficheiros de media guardados; ${conversion.converted.length} imagens convertidas localmente para WebP; ${videoConversion.converted.length} vídeos convertidos localmente para GIF até 7 MB; ${job.assets.filter((a) => a.animated).length} animações preservadas.${job.limitations.length ? " " + job.limitations.length + " limitações; consulta os detalhes." : ""} Revê as pastas copy, apaga o que não queres e confirma o OK.`;
      } catch (e) {
        job.status = "failed";
        job.summary = (e as Error).message;
        if (job.projectPath)
          await logWorkflowEvent(
            job.projectPath,
            "download",
            "recovery-needed",
            job.summary,
          );
      } finally {
        try {
          await persistJob(job, paths);
        } finally {
          active.delete(id);
        }
        if (job.status === "awaiting_review") fireHook("afterDownload", id, paths);
        if (job.status === "failed") fireHook("downloadFailed", id, paths);
      }
    })();
    return job;
  } catch (e) {
    active.delete(id);
    throw e;
  }
}
export async function approveMedia(id: string, paths = jobPaths) {
  const job = await getMediaJob(id, paths);
  if (!job || job.status !== "awaiting_review" || !job.projectPath)
    throw new Error("A recolha não está pronta para revisão.");
  const original = new Map(job.assets.map((a) => [a.original, a]));
  const kept: DownloadedMedia[] = [];
  for (const page of ["advertorial", "content"] as const) {
    const directory = path.join(job.projectPath, page, "copy");
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const relative = `${page}/copy/${entry.name}`;
      const bytes = await readFile(path.join(directory, entry.name));
      const format = mediaFormat(bytes);
      if (!format) continue;
      const digest = createHash("sha256").update(bytes).digest("hex");
      const known = original.get(relative);
      kept.push({
        ...known,
        id: known?.id ?? `${page}-${digest.slice(0, 16)}`,
        page,
        role: known?.role ?? "section",
        sourceUrl: known?.sourceUrl ?? "",
        original: relative,
        width: known?.width ?? 0,
        height: known?.height ?? 0,
        format,
        hash: digest,
        ...animationInfo(bytes, format),
        selected: true,
        action: "keep",
        output: null,
        status: "downloaded",
      });
    }
  }
  if (!kept.length)
    throw new Error(
      "Não há ficheiros de media nas pastas copy. Mantém pelo menos um antes de confirmar.",
    );
  job.assets = kept;
  job.status = "approved";
  job.summary = `Revisão confirmada: ${kept.length} imagens, animações ou vídeos. A fase de IA será implementada depois.`;
  await writeFile(
    path.join(job.projectPath, "content/manifest.json"),
    JSON.stringify(kept, null, 2),
  );
  await persistJob(job, paths);
  return job;
}
