import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm, access } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { adaptAnimation } from "../backend/services/animation.js";
import { prepareBatchImages, importBatchAsset } from "../backend/services/brandBatch.js";
import type { SelectedAsset } from "../backend/services/branding.js";

test("Batch animation sends one representative frame and reuses an invariant edit locally", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "batch-animation-"));
  try {
    const bytes = await sharp(await Promise.all([frame(4), frame(7), frame(4)]), { join: { animated: true } })
      .gif({ delay: [80, 140, 210], loop: 3, keepDuplicateFrames: true }).toBuffer();
    await writeFile(path.join(root, "source.gif"), bytes);
    const asset: SelectedAsset = { path: "source.gif", source: "source.gif", hash: "test", animated: true,
      frameCount: 3, format: "gif", action: "both", status: "pending" };
    const cache = path.join(root, "cache");
    const prepared = await prepareBatchImages(root, [asset], cache);
    assert.equal(prepared.images.length, 1, "Only one representative frame is sent");
    const edited = prepared.images[0].outputTarget;
    await replaceCorner(prepared.images[0].source, edited);
    await importBatchAsset(root, asset, 1, cache, prepared, [
      { path: prepared.images[0].path, status: "completed", output: edited },
    ], async (source, target) => { await writeFile(target, await readFile(source)); });
    const result = await sharp(await readFile(path.join(root, asset.output!)), { animated: true }).metadata();
    assert.equal(result.pages, 3);
    assert.deepEqual(result.delay, [80, 140, 210]);
    assert.equal(result.loop, 3);
    assert.deepEqual(await readFile(path.join(root, "source.gif")), bytes);
    await assert.rejects(() => importBatchAsset(root, { ...asset, status: "pending" }, 2, cache, prepared, []), /pendente/);
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 3 }); }
});

async function frame(moving: number) {
  const raw = Buffer.alloc(16 * 16 * 4, 255);
  for (let y = 8; y < 12; y++)
    for (let x = moving; x < moving + 3; x++) {
      const offset = (y * 16 + x) * 4;
      raw[offset] = 0;
      raw[offset + 1] = 0;
    }
  return sharp(raw, { raw: { width: 16, height: 16, channels: 4 } })
    .webp({ lossless: true })
    .toBuffer();
}
async function replaceCorner(source: string, target: string) {
  const { data, info } = await sharp(await readFile(source))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let y = 1; y < 4; y++)
    for (let x = 1; x < 4; x++) {
      const p = (y * info.width + x) * 4;
      data[p] = 230;
      data[p + 1] = 50;
      data[p + 2] = 10;
    }
  await writeFile(
    target,
    await sharp(data, {
      raw: { width: info.width, height: info.height, channels: 4 },
    })
      .webp({ lossless: true })
      .toBuffer(),
  );
  return true;
}

test("batch overlay edits a corner wordmark across moving frames without freezing the scene", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "batch-overlay-"));
  try {
    const source = path.join(root, "source.gif");
    const target = path.join(root, "edited.gif");
    const inputs = await Promise.all([0, 1, 2].map(async (index) => {
      const pixels = Buffer.alloc(100 * 100 * 4, 255);
      for (let y = 2; y < 10; y++)
        for (let x = 2; x < 10; x++) {
          const p = (y * 100 + x) * 4;
          pixels[p] = 100 + index * 40;
          pixels[p + 1] = 30;
          pixels[p + 2] = 30;
        }
      for (let y = 50; y < 60; y++)
        for (let x = 20 + index * 10; x < 30 + index * 10; x++) {
          const p = (y * 100 + x) * 4;
          pixels[p] = pixels[p + 1] = pixels[p + 2] = 0;
        }
      return sharp(pixels, { raw: { width: 100, height: 100, channels: 4 } })
        .webp({ lossless: true }).toBuffer();
    }));
    await writeFile(source, await sharp(inputs, { join: { animated: true } })
      .gif({ delay: [80, 120, 160], loop: 0, keepDuplicateFrames: true }).toBuffer());
    let calls = 0;
    await adaptAnimation(source, target, path.join(root, "work"), async (input, output) => {
      calls++;
      const pixels = await sharp(await readFile(input)).ensureAlpha().raw().toBuffer();
      for (let y = 2; y < 10; y++)
        for (let x = 2; x < 10; x++) {
          const p = (y * 100 + x) * 4;
          pixels[p] = 20;
          pixels[p + 1] = 50;
          pixels[p + 2] = 200;
        }
      await writeFile(output, await sharp(pixels, { raw: { width: 100, height: 100, channels: 4 } })
        .webp({ lossless: true }).toBuffer());
      return true;
    }, undefined, false, true);
    assert.equal(calls, 1);
    const metadata = await sharp(await readFile(target), { animated: true }).metadata();
    assert.equal(metadata.pages, 3);
    assert.deepEqual(metadata.delay, [80, 120, 160]);
    for (let index = 0; index < 3; index++) {
      const original = await sharp(source, { page: index, pages: 1 }).ensureAlpha().raw().toBuffer();
      const edited = await sharp(target, { page: index, pages: 1 }).ensureAlpha().raw().toBuffer();
      assert.ok(edited[(4 * 100 + 4) * 4 + 2] > 170, "The corner overlay must be present");
      const moving = (54 * 100 + 24 + index * 10) * 4;
      assert.deepEqual(edited.subarray(moving, moving + 4), original.subarray(moving, moving + 4));
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

for (const format of ["gif", "webp"] as const)
  test(`${format}: local rebuild preserves all delays, dimensions, loop and movement using one invariant-region edit`, async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "media-animation-"));
    try {
      const frames = await Promise.all([frame(4), frame(7), frame(10)]);
      const source = path.join(root, `source.${format}`),
        target = path.join(root, `adapted.${format}`);
      const pipeline = sharp(frames, { join: { animated: true } });
      const bytes =
        format === "gif"
          ? await pipeline
              .gif({
                delay: [80, 140, 210],
                loop: 3,
                keepDuplicateFrames: true,
              })
              .toBuffer()
          : await pipeline
              .webp({ lossless: true, delay: [80, 140, 210], loop: 3 })
              .toBuffer();
      await writeFile(source, bytes);
      let calls = 0;
      await adaptAnimation(
        source,
        target,
        path.join(root, "work"),
        async (input, output) => {
          calls++;
          return replaceCorner(input, output);
        },
      );
      assert.equal(
        calls,
        1,
        "A stationary product region should only need one image edit",
      );
      const metadata = await sharp(await readFile(target), {
        animated: true,
      }).metadata();
      assert.equal(metadata.width, 16);
      assert.equal(metadata.pageHeight, 16);
      assert.equal(metadata.pages, 3);
      assert.equal(metadata.loop, 3);
      assert.deepEqual(metadata.delay, [80, 140, 210]);
      for (let i = 0; i < 3; i++) {
        const before = await sharp(await readFile(source), {
          page: i,
          pages: 1,
        })
          .ensureAlpha()
          .raw()
          .toBuffer();
        const after = await sharp(await readFile(target), { page: i, pages: 1 })
          .ensureAlpha()
          .raw()
          .toBuffer();
        for (let y = 8; y < 12; y++)
          assert.deepEqual(
            after.subarray(y * 16 * 4, (y + 1) * 16 * 4),
            before.subarray(y * 16 * 4, (y + 1) * 16 * 4),
            "Moving area must stay intact",
          );
        assert.equal(after[(1 * 16 + 1) * 4], 230);
      }
      assert.deepEqual(
        await readFile(source),
        bytes,
        "Original animation must remain byte-for-byte intact",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

test("Moving edits are processed frame by frame; interrupted work resumes from cached completed frames", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "media-animation-resume-"));
  try {
    const source = path.join(root, "source.gif"),
      target = path.join(root, "out.gif"),
      work = path.join(root, "work");
    await writeFile(
      source,
      await sharp(await Promise.all([frame(4), frame(7), frame(10)]), {
        join: { animated: true },
      })
        .gif({ delay: [80, 140, 210], loop: 0 })
        .toBuffer(),
    );
    const editMoving = async (input: string, output: string) => {
      const { data, info } = await sharp(await readFile(input))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      for (let i = 0; i < data.length; i += 4)
        if (data[i] < 10) {
          data[i] = 20;
          data[i + 1] = 200;
          data[i + 2] = 10;
        }
      await writeFile(
        output,
        await sharp(data, {
          raw: { width: info.width, height: info.height, channels: 4 },
        })
          .webp({ lossless: true })
          .toBuffer(),
      );
      return true;
    };
    await assert.rejects(
      () =>
        adaptAnimation(source, target, work, async (input, output, index) =>
          index === 1 ? false : editMoving(input, output),
        ),
      /Frame 2/,
    );
    await assert.rejects(
      () => access(target),
      "No partial animation may be published",
    );
    let calls = 0;
    await adaptAnimation(source, target, work, async (input, output) => {
      calls++;
      return editMoving(input, output);
    });
    assert.equal(
      calls,
      2,
      "The already edited first frame must not be generated again",
    );
    assert.deepEqual(
      (await sharp(await readFile(target), { animated: true }).metadata())
        .delay,
      [80, 140, 210],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("A reviewed static region confines the edit while retaining the original animated background", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "animation-regions-"));
  try {
    const source = path.join(root, "source.gif"),
      target = path.join(root, "result.gif");
    await writeFile(
      source,
      await sharp(await Promise.all([frame(4), frame(7), frame(10)]), {
        join: { animated: true },
      })
        .gif({ delay: [80, 140, 210], loop: 0 })
        .toBuffer(),
    );
    let calls = 0;
    await adaptAnimation(
      source,
      target,
      path.join(root, "work"),
      async (input, output) => {
        calls++;
        await writeFile(
          output,
          await sharp(await readFile(input))
            .negate({ alpha: false })
            .webp({ lossless: true })
            .toBuffer(),
        );
        return true;
      },
      async (first, sheets, width, height, count) => {
        assert.equal(count, 3);
        assert.equal(width, 16);
        assert.equal(height, 16);
        await access(first);
        assert.equal(sheets.length, 1);
        await access(sheets[0]);
        return [{ left: 0, top: 0, width: 7, height: 7 }];
      },
    );
    assert.equal(
      calls,
      1,
      "A full-frame generation should be reused only in the approved stationary region",
    );
    for (let i = 0; i < 3; i++) {
      const before = await sharp(await readFile(source), { page: i, pages: 1 })
        .ensureAlpha()
        .raw()
        .toBuffer();
      const after = await sharp(await readFile(target), { page: i, pages: 1 })
        .ensureAlpha()
        .raw()
        .toBuffer();
      for (let y = 8; y < 16; y++)
        assert.deepEqual(
          after.subarray(y * 64, (y + 1) * 64),
          before.subarray(y * 64, (y + 1) * 64),
        );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
