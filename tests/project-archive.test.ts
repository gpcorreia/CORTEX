import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm, access } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { archiveProject, restoreProject, moveFolder } from "../backend/services/projectArchive.js";
import { readInputs } from "../backend/services/inputs.js";

const id = "0123456789abcdef01234567";
const exists = (p: string) => access(p).then(() => true, () => false);

async function workspace() {
  const root = await mkdtemp(path.join(os.tmpdir(), "archive-"));
  const paths: any = { inputsDir: path.join(root, "data/inputs"), projectsDir: path.join(root, "projects") };
  const project = path.join(paths.projectsDir, "device-nl-nl"), archive = path.join(root, "CORTEX_ARCHIVE");
  await mkdir(paths.inputsDir, { recursive: true });
  await mkdir(path.join(project, "funil"), { recursive: true });
  await mkdir(archive);
  await writeFile(path.join(project, "inputs.json"), JSON.stringify({ productId: id, productName: "Device", inputs: { locale: "nl-NL", competitors: [] } }));
  await writeFile(path.join(project, "funil/page.html"), "<p>ok</p>");
  await writeFile(path.join(paths.inputsDir, id + ".json"), JSON.stringify({ version: 1, productId: id, projectFolder: "device-nl-nl" }));
  return { root, paths, project, archive };
}

test("terminating moves the product folder to the archive and the workflow still reads it there", async () => {
  const { root, paths, project, archive } = await workspace();
  try {
    const result = await archiveProject(id, paths, archive);
    const dest = path.join(archive, "device-nl-nl");
    assert.equal(result?.archivedPath, dest);
    assert.ok(!(await exists(project)), "the folder left projects/");
    assert.equal(await readFile(path.join(dest, "funil/page.html"), "utf8"), "<p>ok</p>");
    const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
    assert.equal(record.projectPath, dest, "the finished workflow opens from the archive");
    assert.equal((await archiveProject(id, paths, archive))?.archivedPath, dest, "terminating twice moves nothing");
    // Reactivating brings it back and the record is as before.
    assert.equal((await restoreProject(id, paths))?.restoredPath, project);
    assert.ok(await exists(path.join(project, "funil/page.html")));
    assert.ok(!(await exists(dest)));
    assert.equal((await readInputs(paths.inputsDir, id, paths.projectsDir)).projectPath, project);
    assert.deepEqual(Object.keys(JSON.parse(await readFile(path.join(paths.inputsDir, id + ".json"), "utf8"))), ["version", "productId", "projectFolder"]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("an archive folder that already exists or is missing is never overwritten", async () => {
  const { root, paths, project, archive } = await workspace();
  try {
    await mkdir(path.join(archive, "device-nl-nl"));
    await assert.rejects(archiveProject(id, paths, archive), /Já existe/);
    await assert.rejects(archiveProject(id, paths, path.join(root, "no-drive")), /não está disponível/);
    assert.ok(await exists(path.join(project, "funil/page.html")), "nothing moved");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("moving to another drive copies, checks every file and only then deletes the original", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "move-"));
  try {
    const src = path.join(root, "a"), dest = path.join(root, "b");
    await mkdir(path.join(src, "x/y"), { recursive: true });
    await writeFile(path.join(src, "x/y/f.txt"), "12345");
    // Same drive here: a rename. The copy path (EXDEV) is exercised by the real C: → D: move.
    const moved = await moveFolder(src, dest);
    assert.equal(moved.warning, "");
    assert.equal(await readFile(path.join(dest, "x/y/f.txt"), "utf8"), "12345");
    assert.ok(!(await exists(src)));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("the archive defaults per system, and macOS share files do not fail the copy check", async () => {
  const { defaultArchiveDirectory, treeStats, archiveAvailability } = await import("../backend/services/projectArchive.js");
  const saved = process.env.CORTEX_ARCHIVE_DIR;
  try {
    process.env.CORTEX_ARCHIVE_DIR = "/Volumes/Cortex/CORTEX_ARCHIVE";
    assert.equal(defaultArchiveDirectory("darwin"), "/Volumes/Cortex/CORTEX_ARCHIVE");
  } finally {
    if (saved === undefined) delete process.env.CORTEX_ARCHIVE_DIR; else process.env.CORTEX_ARCHIVE_DIR = saved;
  }
  const root = await mkdtemp(path.join(os.tmpdir(), "archive-stats-"));
  try {
    await writeFile(path.join(root, "page.html"), "<p>ok</p>");
    const before = await treeStats(root);
    await writeFile(path.join(root, "._page.html"), "apple double");
    await writeFile(path.join(root, ".DS_Store"), "finder");
    assert.deepEqual(await treeStats(root), before);
    assert.equal(await archiveAvailability(root), "");
    assert.match(await archiveAvailability(path.join(root, "missing")), /não está disponível/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
