import { writeFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  captureOriginalSite,
  type OriginalCaptureReport,
} from "./originalCapture.js";
import { type PageCapture } from "./funnelCapture.js";
import { parseHTML } from "linkedom";

export type MediaRole = "product" | "section" | "review";
export interface Candidate {
  url: string;
  role: MediaRole;
  width: number;
  height: number;
  kind?: "image" | "video";
}
export interface PageMedia {
  visual?: OriginalCaptureReport;
  capture?: PageCapture;
  captureError?: string;
  title: string;
  heading: string;
  assets: Candidate[];
}
export interface DownloadedMedia {
  downloadedOriginal?: string;
  downloadedHash?: string;
  animated?: boolean;
  frameCount?: number | null;
  competitor?: number;
  sources?: { competitor: number; url: string }[];
  id: string;
  page: "advertorial" | "content";
  role: MediaRole;
  sourceUrl: string;
  original: string;
  optimized?: string;
  width: number;
  height: number;
  format: string;
  hash: string;
  selected: boolean;
  action: "keep" | "translate" | "replace" | "both";
  output: string | null;
  status: "downloaded" | "excluded" | "completed" | "pending";
}
export function parseImageSrcset(
  value: string,
): { url: string; size: number }[] {
  const entries: { url: string; size: number }[] = [];
  const matcher = /(?:^|,\s*)(\S+)\s+(\d+(?:\.\d+)?)(?:w|x)(?=\s*(?:,|$))/g;
  for (const match of value.matchAll(matcher))
    entries.push({ url: match[1], size: Number(match[2]) });
  // A single URL may legally contain commas in optimization parameters.
  if (!entries.length && value.trim())
    entries.push({ url: value.trim(), size: 0 });
  return entries.sort((a, b) => b.size - a.size);
}
export function originalImageUrl(source: string, base: string) {
  const url = new URL(source, base);
  if (!["http:", "https:"].includes(url.protocol)) return "";
  if (
    (url.hostname === "img.funnelish.com" &&
      /\.(?:gif|webp|png|jpe?g|avif)$/i.test(url.pathname)) ||
    (url.hostname === "videos.funnelish.com" &&
      /\.(?:mp4|webm|mov)$/i.test(url.pathname))
  )
    url.search = "";
  return url.href;
}
export function animationInfo(bytes: Buffer, format: string) {
  if (format === "webp") {
    let frames = 0;
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const type = bytes.toString("ascii", offset, offset + 4),
        size = bytes.readUInt32LE(offset + 4);
      if (type === "ANMF") frames++;
      offset += 8 + size + (size % 2);
    }
    return {
      animated: frames > 1 || bytes.includes(Buffer.from("ANIM")),
      frameCount: frames || 1,
    };
  }
  if (format === "gif") {
    let offset = 13,
      frames = 0;
    if (bytes.length < 13) return { animated: false, frameCount: 0 };
    if (bytes[10] & 128) offset += 3 * (1 << ((bytes[10] & 7) + 1));
    while (offset < bytes.length) {
      const type = bytes[offset++];
      if (type === 0x3b) break;
      if (type === 0x21) offset++;
      else if (type === 0x2c) {
        if (offset + 9 > bytes.length) break;
        frames++;
        const packed = bytes[offset + 8];
        offset += 9;
        if (packed & 128) offset += 3 * (1 << ((packed & 7) + 1));
        offset++;
      } else break;
      while (offset < bytes.length) {
        const length = bytes[offset++];
        if (!length) break;
        offset += length;
      }
    }
    return { animated: frames > 1, frameCount: frames };
  }
  return { animated: false, frameCount: 1 };
}
async function saveWithoutOverwrite(
  directory: string,
  basename: string,
  bytes: Buffer,
) {
  for (let n = 1; n < 10000; n++) {
    const extension = path.extname(basename),
      name =
        n === 1
          ? basename
          : `${basename.slice(0, -extension.length)} (${n})${extension}`;
    try {
      await writeFile(path.join(directory, name), bytes, { flag: "wx" });
      return name;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const previous = await readFile(path.join(directory, name));
      if (previous.equals(bytes)) return name;
    }
  }
  throw new Error("Não foi possível reservar um nome de ficheiro livre.");
}

export function imageFormat(bytes: Buffer): string | null {
  if (
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  )
    return "webp";
  if (["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6)))
    return "gif";
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpg";
  if (
    bytes.toString("ascii", 4, 8) === "ftyp" &&
    /avif|avis/.test(bytes.toString("ascii", 8, 32))
  )
    return "avif";
  return null;
}
export function mediaFormat(bytes: Buffer): string | null {
  const image = imageFormat(bytes);
  if (image) return image;
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 4, 8) === "ftyp" &&
    /(?:mp4|iso|avc|dash|m4v)/i.test(bytes.toString("ascii", 8, 32))
  )
    return "mp4";
  if (bytes.length >= 4 && bytes.toString("hex", 0, 4) === "1a45dfa3")
    return "webm";
  return null;
}
export function imageAllowed(candidate: Candidate) {
  return (
    candidate.width >= 120 &&
    candidate.height >= 100 &&
    !/\.(?:svg|json|js|css|lottie)(?:[?#]|$)/i.test(candidate.url) &&
    (candidate.kind === "video"
      ? /\.(?:mp4|webm|mov)(?:[?#]|$)/i.test(candidate.url)
      : !/\.(?:mp4|webm|mov)(?:[?#]|$)/i.test(candidate.url))
  );
}
const sizeParams = ["width", "height", "w", "h"];
/** A responsive srcset lists one picture at many widths (Shopify ?width=54…1946).
 *  Keep one file per picture: the original when it was seen (no size parameter),
 *  otherwise the widest variant, with the largest on-page box of the group.
 *  Among variants, one the page actually loaded (in `loaded`) wins: its bytes
 *  are the archived ones, which is how an edited image is later matched back
 *  to its place on the page. A wider variant never loaded has no such match. */
export function collapseSizeVariants(list: Candidate[], loaded: Set<string> = new Set()) {
  const groups = new Map<string, Candidate[]>();
  for (const candidate of list) {
    let key = candidate.url;
    try {
      const u = new URL(candidate.url);
      for (const p of sizeParams) u.searchParams.delete(p);
      key = u.href;
    } catch {}
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(candidate);
  }
  const requested = (c: Candidate) => {
    try {
      const q = new URL(c.url).searchParams;
      if (!sizeParams.some((p) => q.has(p))) return Infinity;
      const w = Number(q.get("width") ?? q.get("w"));
      return Number.isFinite(w) ? w : 0;
    } catch {
      return 0;
    }
  };
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const archived = group.filter((c) => loaded.has(c.url));
    const best = (archived.length ? archived : group).reduce((a, b) =>
      requested(b) > requested(a) ? b : a,
    );
    return {
      ...best,
      role: group.some((c) => c.role === "product") ? "product" : best.role,
      width: Math.max(...group.map((c) => c.width)),
      height: Math.max(...group.map((c) => c.height)),
    };
  });
}
export async function discoverMedia(
  url: string,
  options?: { archiveDirectory?: string },
): Promise<PageMedia> {
  const result = await captureOriginalSite(url, {
    directory: options?.archiveDirectory,
    compare: Boolean(options?.archiveDirectory),
    interactions: Boolean(options?.archiveDirectory),
  });
  const candidates = new Map<string, Candidate>();
  // Only what the page actually shows is downloaded (user, 2026-12-20): hidden
  // leftovers of the competitor's other products (Enery Saver: 24 of 65 images,
  // "SilkTone", "VitaSchlank"…) cost download time and triage credits.
  // Hidden slides of a carousel/gallery still count as shown.
  const SLIDER = '[class*="slider" i],[class*="carousel" i],[class*="swiper" i],[class*="slick" i],[class*="gallery" i],[class*="splide" i],[class*="flickity" i]';
  const shown = new Set<string>(), seen = new Set<string>();
  for (const snapshot of Object.values(result.snapshots)) {
    const doc = snapshot.html ? parseHTML(snapshot.html).document : null;
    const inSlider = (node: string) => Boolean(doc?.querySelector(`[data-visual-node="${node}"]`)?.closest(SLIDER));
    for (const o of snapshot.occurrences) {
      if (
        ["inline-svg", "source", "before", "after"].includes(o.kind) ||
        !o.url ||
        o.url.startsWith("data:") ||
        // <use href="#icon">: a symbol inside the page itself, not a file.
        o.url.startsWith("#")
      )
        continue;
      const target = originalImageUrl(o.url, result.report.url);
      if (!target) continue;
      seen.add(target);
      if ((o.rect.width > 1 && o.rect.height > 1) || inSlider(o.node)) shown.add(target);
      const previous = candidates.get(target);
      candidates.set(target, {
        url: target,
        role: "section",
        width: Math.max(o.rect.width, previous?.width || 0),
        height: Math.max(o.rect.height, previous?.height || 0),
        kind: o.kind === "video" ? "video" : "image",
      });
    }
  }
  const galleryUrls = Object.values(result.snapshots).flatMap(
    (s) => s.html.match(/data-(?:src|original)=["'][^"']+["']/g) ?? [],
  );
  for (const value of galleryUrls) {
    const u = value.replace(/^[^=]+=["']|["']$/g, "");
    const target = originalImageUrl(u, url);
    // A lazy URL whose element the snapshot measured hidden in every view stays out.
    if (target && seen.has(target) && !shown.has(target)) continue;
    if (target) {
      const old = candidates.get(target);
      // A lazy <video data-src="….mp4"> is a video: marking it an image made the
      // download drop it (Pawclara, 2026-12-18: both sales page videos were lost).
      const video = old?.kind === "video" || /\.(?:mp4|webm|mov)$/i.test(new URL(target).pathname);
      candidates.set(target, {
        url: target,
        role: video ? old?.role ?? "section" : "product",
        width: Math.max(120, old?.width || 0),
        height: Math.max(100, old?.height || 0),
        kind: video ? "video" : "image",
      });
    }
  }
  const ignored =
    /favicon|emoji|payment[-_ ]?icon|flag[-_ ]|trustbadge|loader|spinner|avatar|logo/i;
  const loaded = new Set(
    result.report.resources
      .filter((r) => !r.error)
      .map((r) => originalImageUrl(r.url, result.report.url))
      .filter(Boolean),
  );
  const assets = collapseSizeVariants([...candidates.values()], loaded).filter(
    (c) => imageAllowed(c) && !ignored.test(c.url),
  );
  return {
    title: result.capture?.title ?? "",
    heading:
      result.capture?.blocks.find((b) => b.role === "headline")?.source ?? "",
    assets,
    capture: result.capture,
    visual: result.report,
    ...(!result.capture
      ? { captureError: result.report.limitations.join("; ") }
      : {}),
  };
}

export async function downloadMedia(
  project: string,
  page: "advertorial" | "content",
  candidates: Candidate[],
  onProgress: (text: string) => void,
  fetcher: typeof fetch = fetch,
) {
  const assets: DownloadedMedia[] = [];
  const failures: string[] = [];
  const urls = new Set<string>(),
    hashes = new Set<string>();
  await mkdir(path.join(project, page, "copy"), { recursive: true });
  for (const candidate of candidates) {
    if (!imageAllowed(candidate) || urls.has(candidate.url)) continue;
    urls.add(candidate.url);
    try {
      const response = await fetcher(candidate.url, {
        // Big GIFs/videos are downloaded whole and compressed afterwards (≤7 MB).
        signal: AbortSignal.timeout(180000),
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const mime = response.headers.get("content-type") ?? "";
      if (
        mime &&
        !mime.startsWith("image/") &&
        !mime.startsWith("video/") &&
        !mime.startsWith("application/octet-stream") &&
        !mime.startsWith("binary/octet-stream")
      )
        throw new Error("Não é uma imagem.");
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (!response.body) throw new Error("Resposta vazia.");
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        const limit = candidate.kind === "video" ? 500 : 200;
        if (size > limit * 1024 * 1024)
          throw new Error(`Ficheiro superior a ${limit} MB.`);
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      const format = mediaFormat(bytes);
      if (!format) throw new Error("Formato não suportado.");
      const hash = createHash("sha256").update(bytes).digest("hex");
      if (hashes.has(hash)) continue;
      hashes.add(hash);
      const id = `${page}-${hash.slice(0, 16)}`;
      const name = await saveWithoutOverwrite(
        path.join(project, page, "copy"),
        `${id}.${format}`,
        bytes,
      );
      const original = `${page}/copy/${name}`;
      assets.push({
        id,
        page,
        role: candidate.role,
        sourceUrl: candidate.url,
        original,
        width: candidate.width,
        height: candidate.height,
        format,
        hash,
        ...animationInfo(bytes, format),
        selected: true,
        action: "keep",
        output: null,
        status: "downloaded",
      });
      onProgress(
        `${assets.length} ficheiros guardados · ${page === "content" ? "Sales Page" : "Advertorial"}`,
      );
    } catch (e) {
      failures.push(`${candidate.url}: ${(e as Error).message}`);
    }
  }
  return { assets, failures };
}
