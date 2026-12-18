import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import {
  ensureSourceBackup,
  rasterLogoReference,
} from "../backend/services/mediaSources.js";
import sharp from "sharp";

test("Missing source backup is restored only from the exact approved original; mismatched files are preserved", async () => {
  const project = await mkdtemp(path.join(os.tmpdir(), "media-source-"));
  try {
    await mkdir(path.join(project, "content/copy"), { recursive: true });
    await mkdir(path.join(project, "content/generator"));
    const original = Buffer.from("approved source"),
      asset = {
        path: "content/generator/source.png",
        source: "content/copy/selected.png",
        hash: createHash("sha256").update(original).digest("hex"),
      };
    await writeFile(path.join(project, asset.path), original);
    assert.equal(await ensureSourceBackup(project, asset), true);
    assert.deepEqual(
      await readFile(path.join(project, asset.source)),
      original,
    );
    assert.equal(await ensureSourceBackup(project, asset), false);
    await writeFile(path.join(project, asset.source), "changed backup");
    await assert.rejects(
      () => ensureSourceBackup(project, asset),
      /origem foi alterada/,
    );
    assert.equal(
      await readFile(path.join(project, asset.source), "utf8"),
      "changed backup",
    );
    await rm(path.join(project, asset.source));
    await writeFile(path.join(project, asset.path), "changed original");
    await assert.rejects(
      () => ensureSourceBackup(project, asset),
      /generator mudou/,
    );
    await assert.rejects(
      () => ensureSourceBackup(project, { ...asset, source: "../outside.png" }),
      /fora do projeto/,
    );
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("An approved SVG logo becomes a cached transparent WebP reference without modifying the logo", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "logo-reference-"));
  try {
    await mkdir(path.join(root, "brand"));
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><circle cx="10" cy="10" r="8" fill="green"/></svg>',
    );
    await writeFile(path.join(root, "brand/logo.svg"), svg);
    const reference = await rasterLogoReference(
      root,
      "brand/logo.svg",
      path.join(root, "runtime"),
    );
    const meta = await sharp(await readFile(reference)).metadata();
    assert.equal(meta.format, "webp");
    assert.equal(meta.hasAlpha, true);
    assert.equal(
      await rasterLogoReference(
        root,
        "brand/logo.svg",
        path.join(root, "runtime"),
      ),
      reference,
    );
    assert.deepEqual(await readFile(path.join(root, "brand/logo.svg")), svg);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
