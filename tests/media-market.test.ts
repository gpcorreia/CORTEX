import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { transferEditToAnimation } from "../backend/services/animation.js";
import { marketCountries, flagSvg, ensureMarketFlags } from "../backend/services/marketFlags.js";
import { productImageFolder, type FunnelishApi } from "../backend/services/funnelishApi.js";

const W = 80, H = 80;
/** Frame i: grey background, a white square moving along the top, a "product" box at bottom-left. */
function frame(i: number, product: [number, number, number], squareY = 4) {
  const px = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      let c = [120, 120, 120];
      if (x >= 10 + i * 12 && x < 22 + i * 12 && y >= squareY && y < squareY + 12) c = [255, 255, 255];
      // product box with "lettering" stripes in the product colour
      if (x >= 6 && x < 30 && y >= 44 && y < 76) c = x % 4 < 2 ? product : [20, 30, 80];
      px.set([...c, 255], p);
    }
  return px;
}
async function gif(frames: Buffer[], file: string) {
  const encoded = await Promise.all(frames.map((f) => sharp(f, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer()));
  await writeFile(file, await sharp(encoded, { join: { animated: true } }).gif({ delay: frames.map(() => 100), loop: 0 }).toBuffer());
}

test("a still edit of an animation's static product is brought into every frame", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "anim-"));
  try {
    const competitor: [number, number, number] = [230, 200, 40], ours: [number, number, number] = [240, 240, 240];
    await gif([0, 1, 2, 3].map((i) => frame(i, competitor)), path.join(dir, "source.gif"));
    // The edit swaps the product and, like an image model, slightly redraws the rest.
    const edited = frame(0, ours);
    for (let p = 0; p < edited.length; p += 4) if (edited[p] === 120) edited[p] = 126;
    await writeFile(path.join(dir, "still.png"), await sharp(edited, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer());
    const report = await transferEditToAnimation(path.join(dir, "source.gif"), path.join(dir, "still.png"), path.join(dir, "out.gif"));
    assert.ok(report.regions >= 1);
    const meta = await sharp(path.join(dir, "out.gif"), { animated: true }).metadata();
    assert.equal(meta.pages, 4);
    for (let i = 0; i < 4; i++) {
      const raw = await sharp(path.join(dir, "out.gif"), { page: i }).ensureAlpha().raw().toBuffer();
      const at = (x: number, y: number) => [...raw.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)];
      // our product in every frame, the competitor's nowhere
      assert.ok(at(8, 60).every((v) => v > 200) && at(8, 60)[2] > 150, `frame ${i}: ${at(8, 60)}`);
      // the moving square still moves
      assert.ok(at(14 + i * 12, 8).every((v) => v > 230), `frame ${i} square`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an edit over moving content is refused (the caller keeps the still image)", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "anim-"));
  try {
    // The "brand" is the moving square itself.
    await gif([0, 1, 2, 3].map((i) => frame(i, [20, 30, 80], 4)), path.join(dir, "source.gif"));
    const edited = frame(0, [20, 30, 80], 4);
    for (let y = 4; y < 16; y++) for (let x = 10; x < 22; x++) edited.set([200, 20, 20, 255], (y * W + x) * 4);
    await writeFile(path.join(dir, "still.png"), await sharp(edited, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer());
    await assert.rejects(transferEditToAnimation(path.join(dir, "source.gif"), path.join(dir, "still.png"), path.join(dir, "out.gif")), /move-se|por aplicar/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("reviewer flags follow the market: Dutch alternates the Netherlands and Belgium", async () => {
  assert.deepEqual(marketCountries("nl-NL"), ["nl", "be"]);
  assert.deepEqual(marketCountries("nl-BE"), ["nl", "be"]);
  assert.deepEqual(marketCountries("de-DE"), ["de"]);
  assert.deepEqual(marketCountries("sv-SE"), ["se"]);
  assert.deepEqual(marketCountries("xx-ZZ"), []);
  const dir = await mkdtemp(path.join(os.tmpdir(), "flags-"));
  try {
    const files = await ensureMarketFlags(dir, "nl-NL");
    assert.deepEqual(files, ["funil/market-flags/nl.png", "funil/market-flags/be.png"]);
    const nl = await sharp(await readFile(path.join(dir, files[0]))).raw().toBuffer({ resolveWithObject: true });
    const pixel = (y: number) => [...nl.data.subarray((y * nl.info.width + 10) * nl.info.channels, (y * nl.info.width + 10) * nl.info.channels + 3)];
    assert.deepEqual(pixel(5), [0xae, 0x1c, 0x28]); // red on top
    assert.deepEqual(pixel(55), [0x21, 0x46, 0x8b]); // blue at the bottom
    assert.match(flagSvg("be"), /#FDDA24/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("images go into the product's folder in the Funnelish gallery, created once", async () => {
  const folders = [{ id: 7, name: "Veloma" }];
  const posts: any[] = [];
  const api = {
    get: async () => folders,
    post: async (p: string, body: any) => { posts.push([p, body]); folders.push({ id: 9, name: body.name }); return { status: 200, body: { id: 9 } }; },
    uploadImage: async () => "",
  } as unknown as FunnelishApi;
  assert.equal(await productImageFolder(api, "veloma"), 7);
  assert.equal(posts.length, 0);
  assert.equal(await productImageFolder(api, "Kalmera"), 9);
  assert.deepEqual(posts, [["/image-folders", { name: "Kalmera" }]]);
  assert.equal(await productImageFolder(api, "Kalmera"), 9);
  assert.equal(posts.length, 1);
});
