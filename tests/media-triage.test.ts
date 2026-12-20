import { test } from "node:test";
import assert from "node:assert/strict";
import { access, copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { workspaceRoot } from "../backend/config.js";
import { saveInputs, validateInputs } from "../backend/services/inputs.js";
import { getMediaJob, type JobPaths } from "../backend/services/mediaJobs.js";
import { getBrandState } from "../backend/services/branding.js";
import {
  classifyDownloadedMedia,
  languageName,
  moveToGenerator,
  parseVerdicts,
  triageCandidates,
} from "../backend/services/mediaTriage.js";
import { continueAfterDownload, retryDelayMs } from "../backend/services/workflowAutomation.js";
import { workflowHooks } from "../backend/services/workflowHooks.js";

const square = (colour: string, size = 400) =>
  sharp({ create: { width: size, height: size, channels: 3, background: colour } }).webp().toBuffer();

async function project(root: string) {
  const dir = path.join(root, "projects", "fixture-nl-nl");
  for (const sub of ["advertorial/copy", "advertorial/generator", "content/copy", "content/generator", "brand", "funil", "run"])
    await mkdir(path.join(dir, sub), { recursive: true });
  const product = await square("#cc2222"),
    scene = await square("#2244cc"),
    icon = await square("#22cc44", 40);
  await writeFile(path.join(dir, "advertorial/copy/advertorial-a.webp"), product);
  await writeFile(path.join(dir, "content/copy/content-a.webp"), product); // same bytes on the other page
  await writeFile(path.join(dir, "content/copy/content-b.webp"), scene);
  await writeFile(path.join(dir, "content/copy/content-icon.webp"), icon);
  await writeFile(path.join(dir, "content/copy/selected-0123.webp"), scene); // a backup, never a candidate
  return dir;
}

test("automation hooks are empty unless the real server enables them", () => {
  assert.deepEqual(Object.keys(workflowHooks), []);
});

test("candidates skip icons and backups and merge identical images across pages", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "triage-"));
  try {
    const dir = await project(root);
    const { candidates, skipped } = await triageCandidates(dir);
    assert.equal(candidates.length, 2);
    assert.deepEqual(candidates[0].files, ["advertorial/copy/advertorial-a.webp", "content/copy/content-a.webp"]);
    assert.deepEqual(candidates[1].files, ["content/copy/content-b.webp"]);
    assert.deepEqual(skipped, ["content/copy/content-icon.webp"]);
    assert.equal(languageName("nl-NL"), "Dutch");
    assert.throws(() => parseVerdicts({ items: [{ n: 1, product: true, foreignText: false }] }, 2), /2/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("one call classifies every image, the cache avoids a second call, one copy per image moves", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "triage-"));
  try {
    const dir = await project(root);
    const calls: { images: string[]; prompt: string }[] = [];
    const task = async (prompt: string, _cwd: string, _schema: string, writable: boolean, _p?: unknown, images: string[] = []) => {
      assert.equal(writable, false);
      calls.push({ images, prompt });
      return {
        result: { items: [{ n: 1, product: true, foreignText: false, reason: "packshot" }, { n: 2, product: false, foreignText: false, reason: "scene" }] },
        usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5 },
      };
    };
    const options = {
      project: dir,
      cacheDir: path.join(root, "cache"),
      productName: "Device",
      locale: "nl-NL",
      currency: "EUR",
      prompt: async (context: string) => "PROMPT " + context,
      schema: "schema.json",
      task,
    };
    const first = await classifyDownloadedMedia(options);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].images.length, 1); // two tiles fit one contact sheet
    assert.match(calls[0].prompt, /"LANGUAGE":"Dutch"/);
    const sheet = await sharp(calls[0].images[0]).metadata();
    assert.equal(sheet.width, 4 * 384);
    const again = await classifyDownloadedMedia(options);
    assert.equal(calls.length, 1);
    assert.equal(again.cached, true);
    const moved = await moveToGenerator(dir, first.candidates, first.verdicts);
    assert.deepEqual(moved.map((m) => m.path), ["advertorial/generator/advertorial-a.webp"]);
    assert.deepEqual(await readdir(path.join(dir, "content/generator")), []);
    // The duplicate stays in copy for the other page; section 4 maps the edit by hash.
    await access(path.join(dir, "content/copy/content-a.webp"));
    await access(path.join(dir, "content/copy/content-b.webp"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("after the download, the selection is classified, confirmed, moved and the brand names are requested", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "triage-flow-"));
  const id = "e".repeat(24);
  const paths: JobPaths = {
    root,
    inputsDir: path.join(root, "inputs"),
    stateDir: path.join(root, "workflows"),
    projectsDir: path.join(root, "projects"),
  };
  try {
    for (const file of ["agents/prompts/02-brand-and-media.md", "agents/references/media-triage.schema.json", "agents/references/brand-names.schema.json"]) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await copyFile(path.join(workspaceRoot, file), path.join(root, file));
    }
    const dir = await project(root);
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#cc2222" } }).png().toBuffer();
    const inputs = validateInputs({
      competitors: [{ advertorialUrl: "https://example.com/a", salesPageUrl: "https://example.com/p" }],
      createBrand: true,
      locale: "nl-NL",
      currency: "EUR",
      productImage: "data:image/png;base64," + png.toString("base64"),
    });
    await saveInputs(paths.inputsDir, id, inputs, "Device", paths.projectsDir);
    const record = JSON.parse(await readFile(path.join(paths.inputsDir, id + ".json"), "utf8"));
    const projectPath = record.projectPath ? path.resolve(record.projectPath) : dir;
    if (projectPath !== dir) {
      for (const page of ["advertorial", "content"])
        for (const name of await readdir(path.join(dir, page, "copy")))
          await copyFile(path.join(dir, page, "copy", name), path.join(projectPath, page, "copy", name));
    }
    await mkdir(paths.stateDir, { recursive: true });
    await writeFile(
      path.join(paths.stateDir, id + ".json"),
      JSON.stringify({
        productId: id, stage: 2, phase: "review", status: "awaiting_review", projectPath, summary: "", limitations: [],
        assets: [], reviewVersion: 1, inputHash: "", startedAt: "", updatedAt: "", usage: null,
        downloadHash: (await import("node:crypto")).createHash("sha256").update(JSON.stringify({ competitors: inputs.competitors, locale: inputs.locale })).digest("hex"),
      }),
    );
    const schemas: string[] = [];
    const task = async (_prompt: string, _cwd: string, schema: string) => {
      schemas.push(path.basename(schema));
      if (schema.endsWith("media-triage.schema.json"))
        return { result: { items: [{ n: 1, product: true, foreignText: false, reason: "product" }, { n: 2, product: false, foreignText: true, reason: "Hungarian text" }] }, usage: null };
      return {
        result: { options: [
          { name: "Zenvia", kind: "product_adaptation", reason: "a" },
          { name: "Calmora", kind: "creative_related", reason: "b" },
          { name: "Lumora", kind: "creative_related", reason: "c" },
        ] },
        usage: null,
      };
    };
    await continueAfterDownload(id, paths, task, { task, bundles: async () => [] } as any);
    const media = await (async () => {
      for (let i = 0; i < 300; i++) {
        const job = await getMediaJob(id, paths);
        const brand = await getBrandState(id, paths);
        if (job?.triage?.status === "failed") throw Error(job.triage.message);
        if (brand?.status === "awaiting_name_choice") return job!;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw Error("Timed out");
    })();
    assert.equal(media.status, "approved");
    assert.equal(media.triage?.status, "completed");
    assert.deepEqual(media.triage?.moved.map((m) => m.path).sort(), ["advertorial/generator/advertorial-a.webp", "content/generator/content-b.webp"]);
    assert.deepEqual(schemas, ["media-triage.schema.json", "brand-names.schema.json"]);
    // The manifest was written before the move, so every downloaded file keeps its provenance.
    const manifest = JSON.parse(await readFile(path.join(projectPath, "content/manifest.json"), "utf8"));
    assert.ok(manifest.some((a: any) => a.original === "content/copy/content-b.webp"));
    // Handled once per download: a second call does nothing.
    await continueAfterDownload(id, paths, task);
    assert.equal(schemas.length, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("after a restart only downloads that were still running are resumed", async () => {
  const { resumeInterruptedDownloads } = await import("../backend/services/workflowAutomation.js");
  const root = await mkdtemp(path.join(os.tmpdir(), "resume-"));
  const paths: JobPaths = { root, inputsDir: path.join(root, "inputs"), stateDir: path.join(root, "workflows"), projectsDir: path.join(root, "projects") };
  try {
    await mkdir(paths.stateDir, { recursive: true });
    await writeFile(path.join(paths.stateDir, "a".repeat(24) + ".json"), JSON.stringify({ productId: "a".repeat(24), stage: 2, status: "awaiting_review" }));
    await writeFile(path.join(paths.stateDir, "b".repeat(24) + ".json"), JSON.stringify({ productId: "b".repeat(24), stage: 2, status: "failed" }));
    // Running but without saved parameters: it cannot start, and nothing else is touched.
    await writeFile(path.join(paths.stateDir, "c".repeat(24) + ".json"), JSON.stringify({ productId: "c".repeat(24), stage: 2, status: "running" }));
    assert.deepEqual(await resumeInterruptedDownloads(paths), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Automatic retries wait for the time the subscription names, otherwise a few minutes", () => {
  const now = new Date(2026, 11, 19, 17, 12, 0);
  const limit = "You've hit your usage limit. … or try again at 5:58 PM.";
  assert.equal(retryDelayMs(limit, now), (46 + 2) * 60_000);
  assert.equal(retryDelayMs("try again at 9:05 AM", now), (24 * 60 - (17 * 60 + 12) + 9 * 60 + 7) * 60_000);
  assert.equal(retryDelayMs("Falhou a tarefa Codex (1).", now), 3 * 60_000);
});
