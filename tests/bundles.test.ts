import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { chromium } from "playwright";
import { createBundles } from "../backend/services/bundles.js";
test("Local bundles render real WebP files and preserve the approved master", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "bundles-")),
    browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    const encoded = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 512;
      const x = c.getContext("2d")!;
      x.fillStyle = "#43725a";
      x.fillRect(30, 20, 60, 130);
      return c.toDataURL("image/webp", 1).split(",")[1];
    });
    const master = Buffer.from(encoded, "base64");
    await mkdir(path.join(root, "brand"));
    await writeFile(path.join(root, "brand/product-master.webp"), master);
    const results = await createBundles(
      root,
      "brand/product-master.webp",
      [1, 2, 3],
      1,
    );
    assert.equal(results.length, 3);
    for (const result of results) {
      const bytes = await readFile(path.join(root, result.path));
      const dimensions = await page.evaluate(async (b) => {
        const image = await createImageBitmap(
          new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))]),
        );
        const canvas = document.createElement("canvas");
        canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext("2d")!; ctx.drawImage(image, 0, 0);
        if (ctx.getImageData(0, 0, 1, 1).data[3] !== 0)
          throw Error("Branding bundles must have a transparent background");
        const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
        for (let x = 0; x < image.width; x++)
          for (const y of [0, image.height - 1])
            if (pixels[(y * image.width + x) * 4 + 3] !== 0)
              throw Error("Bundle content must not touch a horizontal edge");
        for (let y = 0; y < image.height; y++)
          for (const x of [0, image.width - 1])
            if (pixels[(y * image.width + x) * 4 + 3] !== 0)
              throw Error("Bundle content must not touch a vertical edge");
        return [image.width, image.height];
      }, bytes.toString("base64"));
      assert.deepEqual(dimensions, [1200, 1200]);
    }
    assert.deepEqual(
      await readFile(path.join(root, "brand/product-master.webp")),
      master,
    );
    assert.deepEqual(
      await createBundles(root, "brand/product-master.webp", [1, 2, 3], 1),
      results,
    );
  } finally {
    await browser.close();
    await rm(root, { recursive: true, force: true });
  }
});
