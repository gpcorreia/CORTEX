import { readFile, writeFile, rename, readdir, lstat } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

/**
 * Lossless metadata removal: drops EXIF, XMP, IPTC, text/comments, timestamps
 * and C2PA content credentials (PNG caBX, JPEG APP11/JUMBF, WebP C2PA chunk)
 * without re-encoding, so pixels and colour (ICC/sRGB/gamma) stay identical.
 * Returns the same Buffer instance when there is nothing to remove.
 */
export function stripImageMetadata(bytes: Buffer): Buffer {
  if (isPng(bytes)) return stripPng(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return stripJpeg(bytes);
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return stripWebp(bytes);
  if (bytes.toString("latin1", 0, 4) === "GIF8") return stripGif(bytes);
  return bytes;
}

export const imageHasMetadata = (bytes: Buffer) => stripImageMetadata(bytes) !== bytes;

const isPng = (b: Buffer) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a;

// Ancillary PNG chunks that change how pixels look (or animate) are kept.
const PNG_KEEP = new Set(["tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "acTL", "fcTL", "fdAT"]);
function stripPng(b: Buffer) {
  const parts: Buffer[] = [b.subarray(0, 8)];
  let o = 8, removed = false;
  while (o + 12 <= b.length) {
    const n = b.readUInt32BE(o), type = b.toString("latin1", o + 4, o + 8), end = o + 12 + n;
    if (end > b.length) return b; // truncated: leave untouched
    const critical = type.charCodeAt(0) < 97; // uppercase first letter
    if (critical || PNG_KEEP.has(type)) parts.push(b.subarray(o, end));
    else removed = true;
    o = end;
    if (type === "IEND") break;
  }
  return removed ? Buffer.concat(parts) : b;
}

function stripJpeg(b: Buffer) {
  const parts: Buffer[] = [b.subarray(0, 2)];
  let o = 2, removed = false;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) return b;
    const marker = b[o + 1];
    if (marker === 0xd9) { parts.push(b.subarray(o)); break; }
    const n = b.readUInt16BE(o + 2), end = o + 2 + n;
    if (end > b.length) return b;
    if (marker === 0xda) { parts.push(b.subarray(o)); break; } // scan data to the end
    const app = marker >= 0xe0 && marker <= 0xef;
    const keep =
      !app && marker !== 0xfe ||                 // non-APP, non-comment segments
      marker === 0xe0 && b.toString("latin1", o + 4, o + 8) === "JFIF" ||
      marker === 0xe2 && b.toString("latin1", o + 4, o + 15) === "ICC_PROFILE" ||
      marker === 0xee && b.toString("latin1", o + 4, o + 9) === "Adobe"; // colour transform
    if (keep) parts.push(b.subarray(o, end));
    else removed = true;
    o = end;
  }
  return removed ? Buffer.concat(parts) : b;
}

const WEBP_KEEP = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);
function stripWebp(b: Buffer) {
  const chunks: Buffer[] = [];
  let o = 12, removed = false;
  while (o + 8 <= b.length) {
    const type = b.toString("latin1", o, o + 4), n = b.readUInt32LE(o + 4), end = o + 8 + n + (n & 1);
    if (o + 8 + n > b.length) return b;
    if (WEBP_KEEP.has(type)) chunks.push(Buffer.from(b.subarray(o, Math.min(end, b.length))));
    else removed = true;
    o = end;
  }
  if (!removed) return b;
  const vp8x = chunks.find((c) => c.toString("latin1", 0, 4) === "VP8X");
  if (vp8x) vp8x[8] &= ~(0x08 | 0x04); // clear EXIF and XMP flags
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "latin1");
  header.writeUInt32LE(body.length + 4, 4);
  header.write("WEBP", 8, "latin1");
  return Buffer.concat([header, body]);
}

function stripGif(b: Buffer) {
  if (b.length < 13) return b;
  let o = 13;
  if (b[10] & 0x80) o += 3 * (1 << ((b[10] & 7) + 1)); // global colour table
  const parts: Buffer[] = [b.subarray(0, o)];
  let removed = false;
  const skipSubBlocks = (p: number) => { while (p < b.length && b[p] !== 0) p += b[p] + 1; return p + 1; };
  while (o < b.length) {
    const start = o, kind = b[o];
    if (kind === 0x3b) { parts.push(b.subarray(o, o + 1)); break; }
    if (kind === 0x21) {
      const label = b[o + 1];
      const end = skipSubBlocks(o + 2);
      const appId = label === 0xff ? b.toString("latin1", o + 3, o + 14) : "";
      // Keep graphic control and the looping extension; drop comments, plain text and other application data (XMP, C2PA).
      const keep = label === 0xf9 || label === 0xff && /^(NETSCAPE2\.0|ANIMEXTS1\.0)$/.test(appId);
      if (keep) parts.push(b.subarray(start, end)); else removed = true;
      o = end;
    } else if (kind === 0x2c) {
      let p = o + 10;
      if (b[o + 9] & 0x80) p += 3 * (1 << ((b[o + 9] & 7) + 1));
      p = skipSubBlocks(p + 1); // LZW minimum code size, then data
      parts.push(b.subarray(start, p));
      o = p;
    } else return b; // unknown block: leave untouched
    if (o > b.length) return b;
  }
  return removed ? Buffer.concat(parts) : b;
}

/** Strip one file in place (atomic). Returns true when something was removed. */
export async function stripMetadataFile(file: string) {
  const bytes = await readFile(file);
  const clean = stripImageMetadata(bytes);
  if (clean === bytes) return false;
  const temporary = file + "." + randomUUID() + ".tmp";
  await writeFile(temporary, clean, { flag: "wx" });
  await rename(temporary, file);
  return true;
}

const IMAGE = /\.(png|jpe?g|webp|gif)$/i;
/** Strip every image under a folder (no symlinks). Returns the files changed. */
export async function stripMetadataInTree(directory: string): Promise<string[]> {
  const changed: string[] = [];
  let entries;
  try {
    if ((await lstat(directory)).isSymbolicLink()) return changed;
    entries = await readdir(directory, { withFileTypes: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return changed;
    throw e;
  }
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) changed.push(...(await stripMetadataInTree(file)));
    else if (entry.isFile() && IMAGE.test(entry.name) && (await stripMetadataFile(file))) changed.push(file);
  }
  return changed;
}
