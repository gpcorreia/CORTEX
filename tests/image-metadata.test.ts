import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { stripImageMetadata, imageHasMetadata } from "../backend/tools/imageMetadata.js";

const base = () => sharp({ create: { width: 8, height: 6, channels: 3, background: { r: 200, g: 40, b: 90 } } });
const pixels = async (b: Buffer) => (await sharp(b, { animated: true }).raw().toBuffer()).toString("hex");
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const pngChunk = (type: string, data: Buffer) => { const t = Buffer.from(type, "latin1"), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, sum]); };

test("PNG: C2PA (caBX), text and EXIF chunks go, pixels and colour chunks stay", async () => {
  const png = await base().png().toBuffer();
  const iend = png.length - 12;
  const dirty = Buffer.concat([png.subarray(0, 33), pngChunk("gAMA", Buffer.from([0, 0, 0xb1, 0x8f])), pngChunk("caBX", Buffer.from("c2pa manifest")), pngChunk("tEXt", Buffer.from("Software\0ChatGPT")), png.subarray(33, iend), pngChunk("eXIf", Buffer.from("MM\0*")), png.subarray(iend)]);
  assert.ok(imageHasMetadata(dirty));
  const clean = stripImageMetadata(dirty);
  const s = clean.toString("latin1");
  for (const t of ["caBX", "tEXt", "eXIf"]) assert.ok(!s.includes(t), t);
  assert.ok(s.includes("gAMA"));
  assert.equal(await pixels(clean), await pixels(dirty));
  assert.equal(stripImageMetadata(clean), clean, "idempotent");
});

test("JPEG: EXIF/XMP and comments go, ICC profile stays, scan data untouched", async () => {
  const dirty = await base().jpeg().withMetadata({ icc: "srgb" }).withExif({ IFD0: { Artist: "x", Software: "AI" } }).toBuffer();
  const withComment = Buffer.concat([dirty.subarray(0, 2), Buffer.from([0xff, 0xfe, 0, 7]), Buffer.from("hello"), dirty.subarray(2)]);
  const clean = stripImageMetadata(withComment);
  const meta = await sharp(clean).metadata();
  assert.equal(meta.exif, undefined);
  assert.ok(meta.icc, "ICC kept");
  assert.ok(!clean.toString("latin1").includes("hello"));
  assert.equal(await pixels(clean), await pixels(dirty));
});

test("WebP: EXIF and XMP chunks go and the VP8X flags are cleared", async () => {
  const dirty = await base().webp({ lossless: true }).withExif({ IFD0: { Software: "AI" } }).withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"></x:xmpmeta>').toBuffer();
  assert.ok(imageHasMetadata(dirty));
  const clean = stripImageMetadata(dirty);
  const meta = await sharp(clean).metadata();
  assert.equal(meta.exif, undefined);
  assert.equal(meta.xmp, undefined);
  assert.equal(clean.readUInt32LE(4), clean.length - 8, "RIFF size");
  assert.equal(await pixels(clean), await pixels(dirty));
});

test("GIF: comment extension goes, loop extension and frames stay", async () => {
  const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#123456" } }).gif({ loop: 0 }).toBuffer();
  const comment = Buffer.concat([Buffer.from([0x21, 0xfe, 5]), Buffer.from("ezgif"), Buffer.from([0])]);
  const at = gif.length - 1; // before the trailer
  const dirty = Buffer.concat([gif.subarray(0, at), comment, gif.subarray(at)]);
  const clean = stripImageMetadata(dirty);
  assert.ok(!clean.toString("latin1").includes("ezgif"));
  assert.deepEqual(clean, gif);
  assert.equal(await pixels(clean), await pixels(dirty));
});

test("clean and unknown files are returned untouched", async () => {
  const webp = await base().webp().toBuffer();
  assert.equal(stripImageMetadata(webp), webp);
  const other = Buffer.from("not an image");
  assert.equal(stripImageMetadata(other), other);
});
