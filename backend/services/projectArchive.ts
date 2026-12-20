// "Terminar e arquivar": a finished product's folder leaves projects/ for the archive
// (the D:\CORTEX_ARCHIVE disk of the storage PC; on the Mac, that disk shared over SMB and
// mounted under /Volumes). The data/inputs locator keeps where it went, so the finished
// workflow still opens (read-only) and "Reativar" brings the folder back.
import { access, cp, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { atomicWrite } from "./atomicWrite.js";
import { env } from "../configs/env.js";
import { jobPaths, type JobPaths } from "./mediaJobs.js";
import { readInputs } from "./inputs.js";
import { legacyProject } from "./productProject.js";

/** CORTEX_ARCHIVE_DIR (environment or .env) wins; otherwise the usual place per system. */
export const defaultArchiveDirectory = (platform = process.platform) =>
  env.cortexArchiveDir || (platform === "win32" ? "D:\\CORTEX_ARCHIVE" : "/Volumes/cortex_archive");

/**
 * The archive must really be there. On a Mac a share that is not connected leaves no
 * folder, or worse an empty local one under /Volumes: then /Volumes/<share> is not a
 * mount point and nothing may be written there.
 */
export async function archiveAvailability(dir: string): Promise<string> {
  if (!path.isAbsolute(dir) || !(await exists(dir)))
    return `A pasta de arquivo ${dir} não está disponível. Se é a partilha do PC de armazenamento, liga-a no Finder (Ir › Ligar ao servidor) e tenta de novo. Nada foi movido.`;
  const parts = path.resolve(dir).split(path.sep);
  if (parts[1] === "Volumes" && parts[2]) {
    const mount = path.join(path.sep, "Volumes", parts[2]);
    const [volume, root] = await Promise.all([stat(mount), stat(path.join(path.sep, "Volumes"))]);
    if (volume.dev === root.dev)
      return `${mount} não é um disco ligado (a partilha do PC de armazenamento não está montada). Liga-a no Finder e tenta de novo. Nada foi movido.`;
  }
  try {
    await access(dir, constants.W_OK);
  } catch {
    return `Sem permissão de escrita em ${dir}. Confirma a partilha SMB (ler e escrever). Nada foi movido.`;
  }
  return "";
}

interface Locator { archivedPath?: string; archivedFrom?: string; archivedAt?: string; [key: string]: unknown }
const locatorFile = (paths: JobPaths, id: string) => path.join(paths.inputsDir, id + ".json");
const readLocator = async (paths: JobPaths, id: string): Promise<Locator | null> => {
  try {
    return JSON.parse(await readFile(locatorFile(paths, id), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
};
const exists = (p: string) => access(p).then(() => true, () => false);

/** macOS writes these on SMB/exFAT shares by itself; they are not part of the product. */
const systemFile = (name: string) => name === ".DS_Store" || name.startsWith("._") || name === "Thumbs.db";

/** Files and bytes under a folder: a copy is trusted only when both match. */
export async function treeStats(root: string) {
  let files = 0, bytes = 0;
  for (const entry of await readdir(root, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || systemFile(entry.name)) continue;
    files++;
    bytes += (await stat(path.join(entry.parentPath, entry.name))).size;
  }
  return { files, bytes };
}

/**
 * Moves a folder. Same drive: a rename. Another drive (C: → D:): copy, check the copy
 * has every file and byte, and only then delete the original. A failed deletion keeps
 * the complete copy and says what was left behind.
 */
export async function moveFolder(src: string, dest: string) {
  try {
    await rename(src, dest);
    return { copied: false, warning: "" };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
  }
  try {
    await cp(src, dest, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
  } catch (error) {
    // A network drop mid-copy: remove only the partial copy (dest did not exist before).
    await rm(dest, { recursive: true, force: true }).catch(() => {});
    throw Error(`A cópia para ${dest} falhou (${(error as Error).message}); o original ficou intacto.`);
  }
  const [a, b] = await Promise.all([treeStats(src), treeStats(dest)]);
  if (a.files !== b.files || a.bytes !== b.bytes) {
    await rm(dest, { recursive: true, force: true });
    throw Error(`A cópia para ${dest} ficou incompleta (${b.files}/${a.files} ficheiros); nada foi apagado.`);
  }
  try {
    await rm(src, { recursive: true, maxRetries: 3, retryDelay: 500 });
    return { copied: true, warning: "" };
  } catch (error) {
    return { copied: true, warning: `A cópia em ${dest} está completa, mas não consegui apagar a pasta original (${(error as Error).message}). Apaga-a à mão.` };
  }
}

/** Where the product's folder is now (null: the workflow has no folder yet). */
async function currentProject(id: string, paths: JobPaths) {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  if (!record) return null;
  if (typeof record.projectPath === "string") return record.projectPath as string;
  return legacyProject(paths.inputsDir, id, paths.projectsDir, record.inputs?.locale || "");
}

export async function archiveProject(id: string, paths: JobPaths = jobPaths, archiveDir = defaultArchiveDirectory()) {
  const locator = await readLocator(paths, id);
  if (!locator) return null;
  if (locator.archivedPath) return { archivedPath: locator.archivedPath, warning: "" };
  const project = await currentProject(id, paths);
  if (!project || !(await exists(project))) return null;
  const unavailable = await archiveAvailability(archiveDir);
  if (unavailable) throw Object.assign(Error(unavailable), { status: 409 });
  const dest = path.join(archiveDir, path.basename(project));
  if (await exists(dest))
    throw Object.assign(Error(`Já existe ${dest} no arquivo. Nada foi movido nem sobrescrito.`), { status: 409 });
  const moved = await moveFolder(project, dest);
  await atomicWrite(
    locatorFile(paths, id),
    JSON.stringify({ ...locator, archivedPath: dest, archivedFrom: project, archivedAt: new Date().toISOString() }, null, 2),
  );
  return { archivedPath: dest, warning: moved.warning };
}

export async function restoreProject(id: string, paths: JobPaths = jobPaths) {
  const locator = await readLocator(paths, id);
  if (!locator?.archivedPath) return null;
  const from = locator.archivedPath, to = locator.archivedFrom || path.join(paths.projectsDir, path.basename(from));
  if (!(await exists(from)))
    throw Object.assign(Error(`A pasta arquivada ${from} não existe (se está na partilha do PC de armazenamento, liga-a no Finder). Nada foi alterado.`), { status: 409 });
  if (await exists(to))
    throw Object.assign(Error(`Já existe ${to}. Nada foi movido nem sobrescrito.`), { status: 409 });
  const moved = await moveFolder(from, to);
  const { archivedPath: _a, archivedFrom: _f, archivedAt: _t, ...rest } = locator;
  await atomicWrite(locatorFile(paths, id), JSON.stringify(rest, null, 2));
  return { restoredPath: to, warning: moved.warning };
}
