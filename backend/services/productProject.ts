import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const defaultProjectsDirectory = (inputsDir: string) =>
  path.join(
    path.basename(path.dirname(inputsDir)) === "data"
      ? path.dirname(path.dirname(inputsDir))
      : path.dirname(inputsDir),
    "projects",
  );
export function projectDirectory(root: string, folder: string) {
  if (
    !folder ||
    path.basename(folder) !== folder ||
    folder === "." ||
    folder === ".."
  )
    throw Error("Referência de projeto inválida.");
  const project = path.resolve(root, folder);
  if (path.dirname(project) !== path.resolve(root))
    throw Error("Projeto fora da pasta de produtos.");
  return project;
}
export function productSlug(name: string) {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 85) || "product"
  );
}
export async function reserveProject(root: string, name: string) {
  await mkdir(root, { recursive: true });
  for (let i = 1; i < 1000; i++) {
    const project = projectDirectory(root, name + (i === 1 ? "" : `-${i}`));
    try {
      await mkdir(project);
      return project;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw Error("Não foi possível criar a pasta do produto.");
}
export async function createProjectStructure(project: string) {
  for (const folder of [
    "ads/copy",
    "ads/generator",
    "advertorial/copy",
    "advertorial/generator",
    "brand",
    "content/copy",
    "content/generator",
    "funil",
    "run",
  ])
    await mkdir(path.join(project, folder), { recursive: true });
  try {
    await writeFile(path.join(project, "ads/creative_strategy.md"), "", {
      flag: "wx",
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}
export async function legacyProject(
  inputsDir: string,
  id: string,
  root: string,
  locale: string,
) {
  try {
    const previous = JSON.parse(
      await readFile(
        path.join(path.dirname(inputsDir), "workflows", id + ".json"),
        "utf8",
      ),
    );
    if (
      typeof previous.projectPath === "string" &&
      path.dirname(path.resolve(previous.projectPath)) === path.resolve(root) &&
      path.basename(previous.projectPath).includes("-" + locale.toLowerCase())
    )
      return previous.projectPath as string;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return null;
}
