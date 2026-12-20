import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite } from "./atomicWrite.js";
import { jobPaths, type JobPaths } from "./mediaJobs.js";
import type { Product } from "./research.js";

export interface Lifecycle {
  active: boolean;
  completedAt?: string;
  updatedAt: string;
  reason: string;
  /** Where "Terminar e arquivar" moved the product's folder. */
  archivedPath?: string;
}
export interface Pipeline {
  version: 1;
  syncedAt: string | null;
  products: Product[];
  lifecycle: Record<string, Lifecycle>;
  projects: Record<
    string,
    { name: string; projectPath: string; locale: string }
  >;
  maintenance?: { initialCleanupAt: string };
}
const empty = (): Pipeline => ({
  version: 1,
  syncedAt: null,
  products: [],
  lifecycle: {},
  projects: {},
});
const file = (paths: JobPaths) =>
  path.join(path.dirname(paths.inputsDir), "workflow-pipeline.json");
export async function readPipeline(paths = jobPaths): Promise<Pipeline> {
  try {
    return JSON.parse(await readFile(file(paths), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return empty();
    throw error;
  }
}
const writes = new Map<string, Promise<unknown>>();
export async function updatePipeline<T>(
  change: (state: Pipeline) => T | Promise<T>,
  paths = jobPaths,
): Promise<T> {
  const key = file(paths);
  const task = (writes.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const state = await readPipeline(paths),
        result = await change(state);
      await mkdir(path.dirname(key), { recursive: true });
      await atomicWrite(key, JSON.stringify(state, null, 2));
      return result;
    });
  writes.set(key, task);
  try {
    return await task;
  } finally {
    if (writes.get(key) === task) writes.delete(key);
  }
}
export async function syncPipeline(
  provider: () => Promise<Product[]>,
  paths = jobPaths,
) {
  // Read once, validate completely, then commit. Failure never replaces the last good snapshot.
  const products = await provider();
  if (
    !Array.isArray(products) ||
    products.some(
      (p) => !p || !/^[a-f0-9]{24}$/.test(p.id) || typeof p.name !== "string",
    )
  )
    throw Error("A spreadsheet devolveu produtos inválidos.");
  return updatePipeline((state) => {
    const known = new Set(
      state.products.filter((p) => p.approved).map((p) => p.id),
    );
    const approved = products.filter((p) => p.approved);
    const added = approved.filter(
      (p) =>
        !known.has(p.id) &&
        !p.tested &&
        state.lifecycle[p.id]?.active !== false,
    );
    // Keep approval revocations in the snapshot; lifecycle decisions are never overwritten by sync.
    state.products = [...new Map(products.map((p) => [p.id, p])).values()];
    state.syncedAt = new Date().toISOString();
    return {
      syncedAt: state.syncedAt,
      approved: approved.length,
      added: added.map((p) => ({ id: p.id, name: p.name })),
    };
  }, paths);
}
export function lifecycleFor(
  state: Pipeline,
  id: string,
  product?: Product,
): Lifecycle | undefined {
  return (
    state.lifecycle[id] ??
    (product?.tested
      ? {
          active: false,
          completedAt: state.syncedAt ?? undefined,
          updatedAt: state.syncedAt ?? "",
          reason: "Produto já marcado TESTED na spreadsheet.",
        }
      : undefined)
  );
}
export async function assertWorkflowActive(id: string, paths = jobPaths) {
  const state = await readPipeline(paths),
    product = state.products.find((p) => p.id === id);
  if (lifecycleFor(state, id, product)?.active === false)
    throw Object.assign(
      Error(
        "Este workflow está concluído e desativado. Reativa-o no monitor para continuar.",
      ),
      { status: 409 },
    );
}
export async function setWorkflowLifecycle(
  id: string,
  active: boolean,
  paths = jobPaths,
  archivedPath?: string,
) {
  if (!/^[a-f0-9]{24}$/.test(id)) throw Error("Identificador inválido.");
  return updatePipeline((state) => {
    const now = new Date().toISOString();
    state.lifecycle[id] = {
      active,
      updatedAt: now,
      ...(!active ? { completedAt: now } : {}),
      ...(!active && archivedPath ? { archivedPath } : {}),
      reason: active
        ? "Reativado no monitor."
        : archivedPath
          ? `Terminado no monitor; pasta arquivada em ${archivedPath}.`
          : "Concluído e desativado no monitor.",
    };
    return state.lifecycle[id];
  }, paths);
}
