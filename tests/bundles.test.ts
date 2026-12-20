import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { createBundles, bundleTargets } from "../backend/services/bundles.js";

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "bundles-"));
  await mkdir(path.join(root, "brand"));
  await mkdir(path.join(root, ".media-work/branding-r1"), { recursive: true });
  const master = await sharp({ create: { width: 512, height: 512, channels: 4, background: "transparent" } })
    .composite([{ input: await sharp({ create: { width: 100, height: 300, channels: 4, background: "#43725a" } }).png().toBuffer(), left: 200, top: 100 }])
    .webp({ lossless: true }).toBuffer();
  await writeFile(path.join(root, "brand/product-master.webp"), master);
  return { root, master };
}

test("Imports generated opaque bundle scenes, reuses them without generation and preserves originals", async () => {
  const { root, master } = await fixture();
  try {
    const scene = await sharp({ create: { width: 600, height: 600, channels: 3, background: "#d4c3a2" } }).png().toBuffer();
    const legacy = path.join(root, "brand/pack-3-r1.webp");
    await writeFile(legacy, master);
    for (const target of bundleTargets([1, 3, 5], 1))
      await writeFile(path.join(root, target.source), scene);
    const results = await createBundles(root, "brand/product-master.webp", [1, 3, 5, 3], 1);
    assert.equal(results.length, 3);
    for (const result of results) {
      const meta = await sharp(await readFile(path.join(root, result.path))).metadata();
      assert.equal(meta.format, "webp");
      assert.equal(meta.width, 600);
      assert.equal(meta.height, 600);
      assert.equal(meta.hasAlpha, false);
    }
    await rm(path.join(root, ".media-work"), { recursive: true });
    assert.deepEqual(await createBundles(root, "brand/product-master.webp", [1, 3, 5], 1), results);
    assert.deepEqual(await readFile(path.join(root, "brand/product-master.webp")), master);
    assert.deepEqual(await readFile(legacy), master);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("A missing generated scene cannot fall back to an old transparent bundle", async () => {
  const { root, master } = await fixture();
  try {
    await writeFile(path.join(root, "brand/pack-3-r1.webp"), master);
    await assert.rejects(createBundles(root, "brand/product-master.webp", [3], 1), /não criou o bundle com fundo/);
    await assert.rejects(readFile(path.join(root, "brand/pack-3-lifestyle-r1.webp")), { code: "ENOENT" });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Rejects transparent, non-square and undersized generated bundle scenes", async () => {
  const { root, master } = await fixture();
  try {
    for (const bytes of [master,
      await sharp({ create: { width: 600, height: 512, channels: 3, background: "white" } }).png().toBuffer(),
      await sharp({ create: { width: 256, height: 256, channels: 3, background: "white" } }).png().toBuffer()]) {
      await writeFile(path.join(root, bundleTargets([1], 1)[0].source), bytes);
      await assert.rejects(createBundles(root, "brand/product-master.webp", [1], 1), /fotografia quadrada, opaca/);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
