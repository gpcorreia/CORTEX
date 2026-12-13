import { atomicWrite } from "./atomicWrite.js";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { getMediaJob, jobPaths, type JobPaths } from "./mediaJobs.js";
import { logWorkflowEvent } from "./workflowRun.js";

export interface FunnelInputs {
  funnelName: string;
  slug: string;
  productPrice: string;
  compareAtPrice: string;
  savedAt: string;
}

function normalizedPrice(value: unknown, label: string) {
  if (typeof value !== "string" && typeof value !== "number")
    throw Error(`${label}: indica um preço válido.`);
  const raw = String(value).trim().replace(/\s/g, "");
  if (raw.length > 12 || !/^\d+(?:[,.]\d{1,2})?$/.test(raw))
    throw Error(`${label}: usa um valor positivo com até duas casas decimais.`);
  const [whole, fraction = ""] = raw.replace(",", ".").split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0") || "0");
  if (cents <= 0n || cents > 99999999n)
    throw Error(`${label}: o valor está fora do intervalo permitido.`);
  return { cents, text: `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}` };
}

export function validateFunnelInputs(value: unknown) {
  if (!value || typeof value !== "object") throw Error("Preenche os quatro campos do funil.");
  const input = value as Record<string, unknown>;
  const funnelName = typeof input.funnelName === "string" ? input.funnelName.trim().replace(/\s+/g, " ") : "";
  if (!funnelName || funnelName.length > 120 || /[\u0000-\u001f]/.test(funnelName))
    throw Error("O nome do funil deve ter entre 1 e 120 caracteres.");
  const slug = typeof input.slug === "string" ? input.slug.trim().toLowerCase() : "";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 100)
    throw Error("A slug deve conter apenas letras minúsculas, números e hífenes entre palavras.");
  const productPrice = normalizedPrice(input.productPrice, "Preço do produto");
  const compareAtPrice = normalizedPrice(input.compareAtPrice, "Preço riscado");
  if (compareAtPrice.cents <= productPrice.cents)
    throw Error("O preço riscado deve ser superior ao preço do produto.");
  return {
    funnelName,
    slug,
    productPrice: productPrice.text,
    compareAtPrice: compareAtPrice.text,
  };
}

async function fileFor(id: string, paths: JobPaths) {
  if (!/^[a-f0-9]{24}$/.test(id)) throw Error("Identificador inválido.");
  const media = await getMediaJob(id, paths);
  if (!media?.projectPath) throw Error("Inicia o workflow para criar a pasta do produto.");
  const project = path.resolve(media.projectPath);
  const relative = path.relative(path.resolve(paths.projectsDir), project);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
    throw Error("A pasta do produto está fora do workspace.");
  return path.join(project, "run", "parameters-funnel.json");
}

export async function readFunnelInputs(id: string, paths = jobPaths): Promise<FunnelInputs | null> {
  let file: string;
  try { file = await fileFor(id, paths); }
  catch (error) {
    if ((error as Error).message === "Inicia o workflow para criar a pasta do produto.") return null;
    throw error;
  }
  try {
    const saved = JSON.parse(await readFile(file, "utf8"));
    const fields = validateFunnelInputs(saved);
    if (typeof saved.savedAt !== "string" || !Number.isFinite(Date.parse(saved.savedAt)))
      throw Error("A data de gravação dos parâmetros do funil é inválida.");
    return { ...fields, savedAt: saved.savedAt as string };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function saveFunnelInputs(id: string, value: unknown, paths = jobPaths) {
  const fields = validateFunnelInputs(value);
  const file = await fileFor(id, paths);
  const saved: FunnelInputs = { ...fields, savedAt: new Date().toISOString() };
  await mkdir(path.dirname(file), { recursive: true });
  await atomicWrite(file, JSON.stringify(saved, null, 2) + "\n");
  const media = await getMediaJob(id, paths);
  if (media?.projectPath) {
    await mkdir(path.join(media.projectPath, "funil"), { recursive: true });
    await atomicWrite(path.join(media.projectPath, "funil", "inputs.json"), JSON.stringify(saved, null, 2) + "\n");
    await logWorkflowEvent(media.projectPath, "parameters", "completed", "Parâmetros do funnel guardados.");
  }
  return saved;
}
