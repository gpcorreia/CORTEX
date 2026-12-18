import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  access,
  rm,
} from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import {
  convertProjectImagesToWebp,
  importGeneratedImage,
  convertImageToWebp,
} from "../backend/tools/images.js";
import { createHash } from "node:crypto";
import {
  startDownload,
  getMediaJob,
  type MediaDependencies,
} from "../backend/services/mediaJobs.js";
import { saveInputs } from "../backend/services/inputs.js";
import { downloadMedia } from "../backend/services/mediaCollector.js";

test("Project conversion preserves originals, alpha, dimensions, animations, existing WebPs and selected backups", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "project-webp-"));
  try {
    for (const folder of [
      "content/copy",
      "content/generator",
      "content/originals",
      "ads/copy",
      "brand",
      "unrelated",
    ])
      await mkdir(path.join(root, folder), { recursive: true });
    const transparent = await sharp({
      create: {
        width: 24,
        height: 18,
        channels: 4,
        background: { r: 20, g: 60, b: 90, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();
    const opaque = await sharp({
      create: { width: 12, height: 10, channels: 4, background: "#abcdef" },
    })
      .png()
      .toBuffer();
    const oldWebp = await sharp(opaque).webp().toBuffer();
    const animation = await sharp([transparent, opaque], {
      join: { animated: true },
    })
      .gif({ delay: [100, 200] })
      .toBuffer();
    const animatedWebp = await sharp(animation, { animated: true })
      .webp({ lossless: true })
      .toBuffer();
    await writeFile(path.join(root, "content/copy/hero.png"), transparent);
    await writeFile(path.join(root, "content/copy/hero.webp"), oldWebp);
    await writeFile(path.join(root, "content/copy/demo.gif"), animation);
    await writeFile(path.join(root, "content/copy/demo.webp"), animatedWebp);
    await writeFile(
      path.join(root, "content/generator/selected-backup.png"),
      transparent,
    );
    await writeFile(
      path.join(root, "content/originals/archive.png"),
      transparent,
    );
    await writeFile(path.join(root, "unrelated/untouched.png"), transparent);
    await writeFile(path.join(root, "brand/reference.png"), opaque);
    const report = await convertProjectImagesToWebp(root);
    assert.deepEqual(report.failures, []);
    assert.equal(report.converted.length, 2);
    const converted = report.converted.find(
      (c) => c.source === "content/copy/hero.png",
    )!;
    assert.equal(converted.output, "content/copy/hero (2).webp");
    assert.deepEqual(
      await readFile(path.join(root, converted.archivedOriginal)),
      transparent,
    );
    const result = await sharp(
      await readFile(path.join(root, converted.output)),
    ).metadata();
    assert.equal(result.width, 24);
    assert.equal(result.height, 18);
    assert.equal(result.hasAlpha, true);
    assert.deepEqual(
      await readFile(path.join(root, "content/copy/hero.webp")),
      oldWebp,
    );
    assert.deepEqual(
      await readFile(path.join(root, "content/copy/demo.gif")),
      animation,
    );
    assert.deepEqual(
      await readFile(path.join(root, "content/copy/demo.webp")),
      animatedWebp,
    );
    for (const name of [
      "content/generator/selected-backup.png",
      "content/originals/archive.png",
      "unrelated/untouched.png",
    ])
      assert.deepEqual(await readFile(path.join(root, name)), transparent);
    await assert.rejects(() =>
      access(path.join(root, "content/copy/hero.png")),
    );
    assert.equal(
      (await convertProjectImagesToWebp(root)).converted.length,
      0,
      "Repeated conversion must be idempotent",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Native generated PNG is imported by backend code, without asking AI to convert it", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "generated-webp-"));
  try {
    const generated = path.join(root, "tool-outputs"),
      output = path.join(root, "final.webp");
    await mkdir(generated);
    const bytes = await sharp({
      create: { width: 20, height: 20, channels: 4, background: "#abc" },
    })
      .png()
      .toBuffer();
    const source = path.join(generated, "native.png");
    await writeFile(source, bytes);
    await importGeneratedImage(source, output, undefined, [generated]);
    assert.equal(
      (await sharp(await readFile(output)).metadata()).format,
      "webp",
    );
    assert.deepEqual(await readFile(source), bytes);
    await assert.rejects(
      () =>
        importGeneratedImage(source, path.join(root, "other.webp"), undefined, [
          path.join(root, "missing"),
        ]),
      /diretório de imagens geradas/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("A different generated aspect ratio is normalized locally without cropping, stretching or losing transparency", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "aspect-normalization-"));
  try {
    const source = path.join(root, "native.png"),
      reference = path.join(root, "reference.png"),
      target = path.join(root, "final.webp");
    const marker = await sharp({
      create: { width: 20, height: 20, channels: 4, background: "red" },
    })
      .png()
      .toBuffer();
    const bytes = await sharp({
      create: { width: 80, height: 40, channels: 4, background: "blue" },
    })
      .composite([{ input: marker, left: 30, top: 10 }])
      .png()
      .toBuffer();
    await writeFile(source, bytes);
    for (const transparent of [false, true]) {
      await writeFile(
        reference,
        await sharp({
          create: {
            width: 80,
            height: 80,
            channels: 4,
            background: transparent ? "transparent" : "white",
          },
        })
          .png()
          .toBuffer(),
      );
      const output = transparent ? path.join(root, "alpha.webp") : target;
      await convertImageToWebp(source, output, reference);
      const { data, info } = await sharp(await readFile(output))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      assert.equal(info.width, 80);
      assert.equal(info.height, 80);
      let red = 0;
      for (let p = 0; p < data.length; p += 4)
        if (
          data[p] === 255 &&
          data[p + 1] === 0 &&
          data[p + 2] === 0 &&
          data[p + 3] === 255
        )
          red++;
      assert.equal(
        red,
        400,
        "20x20 marker must keep its shape and full content",
      );
      assert.equal(
        data[3],
        transparent ? 0 : 255,
        "Padding must preserve the reference's transparent/opaque background",
      );
    }
    assert.deepEqual(await readFile(source), bytes);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Download finishes local conversion before review and updates the manifest and original provenance", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "download-webp-"));
  try {
    const id = "e".repeat(24),
      paths = {
        root,
        inputsDir: path.join(root, "inputs"),
        stateDir: path.join(root, "state"),
        projectsDir: path.join(root, "projects"),
      };
    const bytes = await sharp({
      create: { width: 40, height: 30, channels: 4, background: "#def" },
    })
      .png()
      .toBuffer();
    await saveInputs(paths.inputsDir, id, {
      competitors: [
        {
          advertorialUrl: "https://example.com/article",
          salesPageUrl: "https://example.com/product",
        },
      ],
      locale: "nl-NL",
      currency: "EUR",
      createBrand: false,
      productImage: null,
    });
    const deps: MediaDependencies = {
      discover: async () => ({
        title: "Product",
        heading: "Product",
        assets: [
          {
            url: "https://example.com/hero.png",
            role: "product",
            width: 400,
            height: 300,
          },
        ],
      }),
      download: (project, page, candidates, progress) =>
        downloadMedia(
          project,
          page,
          candidates,
          progress,
          (async () =>
            new Response(bytes, {
              headers: { "content-type": "image/png" },
            })) as typeof fetch,
        ),
    };
    await startDownload(id, paths, deps, "Product");
    let job;
    for (let i = 0; i < 300; i++) {
      job = await getMediaJob(id, paths);
      if (job?.status !== "running") break;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(job?.status, "awaiting_review", job?.summary ?? "Missing job");
    assert.deepEqual(job?.limitations, []);
    for (const asset of job!.assets) {
      assert.equal(asset.format, "webp");
      assert.ok(asset.original.endsWith(".webp"));
      assert.deepEqual(
        await readFile(path.join(job!.projectPath!, asset.downloadedOriginal!)),
        bytes,
      );
      assert.equal(
        asset.downloadedHash,
        createHash("sha256").update(bytes).digest("hex"),
      );
      assert.equal(
        asset.hash,
        createHash("sha256")
          .update(await readFile(path.join(job!.projectPath!, asset.original)))
          .digest("hex"),
      );
    }
    const manifest = JSON.parse(
      await readFile(
        path.join(job!.projectPath!, "content/manifest.json"),
        "utf8",
      ),
    );
    assert.deepEqual(manifest, job!.assets);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
