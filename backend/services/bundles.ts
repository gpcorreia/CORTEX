import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import { imageFormat } from "./mediaCollector.js";
export async function createBundles(
  project: string,
  master: string,
  quantities: number[],
  revision: number,
  replaceExisting = false,
) {
  if (
    !quantities.length ||
    quantities.some((n) => !Number.isInteger(n) || n < 1 || n > 12)
  )
    throw Error("Indica as quantidades das ofertas (1 a 12 unidades).");
  const bytes = await readFile(path.join(project, master));
  const metadata = await sharp(bytes).metadata();
  if (
    (metadata.width ?? 0) < 512 ||
    (metadata.height ?? 0) < 512 ||
    metadata.hasAlpha !== true
  )
    throw Error(
      "O product master tem de ter pelo menos 512x512 e fundo transparente antes de criar bundles.",
    );
  const alpha = (await sharp(bytes).ensureAlpha().stats()).channels[3];
  if (alpha.min > 12 || alpha.max < 243)
    throw Error(
      "O product master não contém transparência válida para criar bundles.",
    );
  const browser = await chromium.launch({ channel: "chrome" });
  const outputs: { quantity: number; path: string }[] = [];
  try {
    const page = await browser.newPage();
    for (const quantity of [...new Set(quantities)]) {
      const existing = `brand/pack-${quantity}-r${revision}.webp`;
      if (!replaceExisting)
        try {
          const stored = await readFile(path.join(project, existing));
          if (imageFormat(stored) !== "webp")
            throw Error("Bundle existente inválido.");
          outputs.push({ quantity, path: existing });
          continue;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        }
      const data = await page.evaluate(
        async ({ encoded, count }) => {
          const image = await createImageBitmap(
            new Blob([Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))]),
          );
          const sample = document.createElement("canvas");
          sample.width = image.width;
          sample.height = image.height;
          const sx = sample.getContext("2d")!;
          sx.drawImage(image, 0, 0);
          const rgba = sx.getImageData(0, 0, sample.width, sample.height).data;
          let left = image.width,
            top = image.height,
            right = 0,
            bottom = 0;
          for (let y = 0; y < image.height; y++)
            for (let x = 0; x < image.width; x++)
              if (rgba[(y * image.width + x) * 4 + 3] > 12) {
                left = Math.min(left, x);
                right = Math.max(right, x);
                top = Math.min(top, y);
                bottom = Math.max(bottom, y);
              }
          if (right <= left || bottom <= top)
            throw Error("O master não contém um produto visível.");
          const canvas = document.createElement("canvas");
          canvas.width = 1200;
          canvas.height = 1200;
          const ctx = canvas.getContext("2d")!;
          ctx.clearRect(0, 0, 1200, 1200);
          const sourceWidth = right - left + 1,
            sourceHeight = bottom - top + 1;
          type Placement = {
            centerX: number;
            y: number;
            height: number;
            maxWidth: number;
          };
          let placements: Placement[];
          if (count === 1) {
            placements = [
              { centerX: 600, y: 140, height: 920, maxWidth: 1040 },
            ];
          } else if (count === 2) {
            placements = [
              { centerX: 420, y: 280, height: 750, maxWidth: 820 },
              { centerX: 780, y: 280, height: 750, maxWidth: 820 },
            ];
          } else if (count === 3) {
            // Compact frontal triangle: two units behind and one dominant unit in front.
            placements = [
              { centerX: 410, y: 145, height: 650, maxWidth: 700 },
              { centerX: 790, y: 145, height: 650, maxWidth: 700 },
              { centerX: 600, y: 395, height: 700, maxWidth: 760 },
            ];
          } else if (count === 5) {
            // Tight layered pyramid instead of a spaced two-row grid.
            placements = [
              { centerX: 400, y: 95, height: 570, maxWidth: 570 },
              { centerX: 800, y: 95, height: 570, maxWidth: 570 },
              { centerX: 420, y: 310, height: 600, maxWidth: 590 },
              { centerX: 780, y: 310, height: 600, maxWidth: 590 },
              { centerX: 600, y: 510, height: 620, maxWidth: 620 },
            ];
          } else {
            const backCount = Math.ceil(count / 2),
              frontCount = count - backCount,
              backSpacing = Math.min(235, 760 / Math.max(1, backCount - 1)),
              frontSpacing = Math.min(250, 650 / Math.max(1, frontCount - 1));
            placements = [];
            for (let i = 0; i < backCount; i++)
              placements.push({
                centerX: 600 + (i - (backCount - 1) / 2) * backSpacing,
                y: 95,
                height: count <= 6 ? 720 : 650,
                maxWidth: count <= 6 ? 600 : 500,
              });
            for (let i = 0; i < frontCount; i++)
              placements.push({
                centerX: 600 + (i - (frontCount - 1) / 2) * frontSpacing,
                y: count <= 6 ? 330 : 365,
                height: count <= 6 ? 790 : 720,
                maxWidth: count <= 6 ? 620 : 520,
              });
          }
          for (const placement of placements) {
            const scale = Math.min(
              placement.height / sourceHeight,
              placement.maxWidth / sourceWidth,
            );
            const w = sourceWidth * scale,
              h = sourceHeight * scale,
              x = placement.centerX - w / 2,
              y = placement.y;
            ctx.save();
            ctx.shadowColor = "rgba(0,0,0,.12)";
            ctx.shadowBlur = 14;
            ctx.shadowOffsetY = 8;
            ctx.drawImage(
              image,
              left,
              top,
              right - left + 1,
              bottom - top + 1,
              x,
              y,
              w,
              h,
            );
            ctx.restore();
          }
          return canvas.toDataURL("image/webp", 1).split(",")[1];
        },
        { encoded: bytes.toString("base64"), count: quantity },
      );
      const file = `brand/pack-${quantity}-r${revision}.webp`;
      await writeFile(
        path.join(project, file),
        Buffer.from(data, "base64"),
        replaceExisting ? undefined : { flag: "wx" },
      );
      outputs.push({ quantity, path: file });
    }
  } finally {
    await browser.close();
  }
  return outputs;
}
