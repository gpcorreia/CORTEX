import { createHash } from "node:crypto";
import { access, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { mediaFormat } from "./mediaCollector.js";
import type { TokenUsage } from "./codexTask.js";

/**
 * Automatic generator selection for section 2. One image goes to `<page>/generator`
 * when it (1) shows the product being sold, or (2) carries readable text in a language
 * other than the target market's. Code builds numbered contact sheets locally and the
 * AI classifies them all in a single cheap call; results are cached by content.
 */
export const TRIAGE_VERSION = "3";
/** Workflows whose classification is queued or running in this process. */
export const triageActive = new Set<string>();
const TILE = 384,
  LABEL = 34,
  COLUMNS = 4,
  ROWS = 3,
  PER_SHEET = COLUMNS * ROWS;
/** Icons, ticks, flags and stars: never worth a tile or an edit. */
const MIN_SIDE = 160;

export interface TriageCandidate {
  n: number;
  hash: string;
  /** Every copy of the same bytes, e.g. advertorial/copy/x.webp and content/copy/x.webp. */
  files: string[];
  animated: boolean;
}
export interface TriageVerdict {
  n: number;
  product: boolean;
  foreignText: boolean;
  hero?: boolean;
  reason: string;
}
export type TriageTask = (
  prompt: string,
  cwd: string,
  schema: string,
  writable: boolean,
  progress?: (message: string) => void,
  images?: string[],
  timeoutMinutes?: number,
) => Promise<{ result: any; usage: TokenUsage | null }>;

const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

export function languageName(locale: string) {
  const code = locale.split(/[-_]/)[0];
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || code;
  } catch {
    return code;
  }
}

/** Downloaded files still in the copy folders (not backups), one entry per distinct image. */
export async function triageCandidates(project: string) {
  const byHash = new Map<string, TriageCandidate>();
  const skipped: string[] = [];
  for (const page of ["advertorial", "content"]) {
    const directory = path.join(project, page, "copy");
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || entry.name.startsWith("selected-")) continue;
      const relative = `${page}/copy/${entry.name}`;
      const bytes = await readFile(path.join(directory, entry.name));
      const format = mediaFormat(bytes);
      if (!format || !["webp", "gif", "png", "jpg", "jpeg", "avif"].includes(format)) continue;
      let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
      try {
        meta = await sharp(bytes, { animated: false }).metadata();
      } catch {
        skipped.push(relative);
        continue;
      }
      const width = meta.width ?? 0,
        height = meta.pageHeight ?? meta.height ?? 0;
      if (Math.max(width, height) < MIN_SIDE) {
        skipped.push(relative);
        continue;
      }
      const hash = sha(bytes);
      const known = byHash.get(hash);
      if (known) known.files.push(relative);
      else
        byHash.set(hash, {
          n: byHash.size + 1,
          hash,
          files: [relative],
          animated: (meta.pages ?? 1) > 1,
        });
    }
  }
  return { candidates: [...byHash.values()], skipped };
}

async function tile(project: string, candidate: TriageCandidate) {
  const bytes = await readFile(path.join(project, candidate.files[0]));
  // Animations: a middle frame shows the product or the caption better than the first.
  let page = 0;
  if (candidate.animated) {
    const meta = await sharp(bytes, { animated: false }).metadata();
    page = Math.floor((meta.pages ?? 1) / 2);
  }
  // Transparent images go on mid-grey: white logos/text (e.g. a white masthead) vanish on
  // white and black ones on black (Enery Saver, 2026-12-19: two tiles reached the AI blank).
  const transparent = (await sharp(bytes, { page }).metadata()).hasAlpha;
  const backdrop = transparent ? "#808080" : "#ffffff";
  const image = await sharp(bytes, { page })
    .flatten({ background: backdrop })
    .resize(TILE, TILE, { fit: "contain", background: backdrop })
    .png()
    .toBuffer();
  const label = Buffer.from(
    `<svg width="${TILE}" height="${LABEL}"><rect width="100%" height="100%" fill="#111"/><text x="10" y="25" font-family="Arial" font-size="24" font-weight="bold" fill="#ffd400">#${candidate.n}${candidate.animated ? " (GIF)" : ""}</text></svg>`,
  );
  return { image, label };
}

/** Numbered contact sheets of 12 tiles, written to `directory`. */
export async function buildContactSheets(project: string, candidates: TriageCandidate[], directory: string) {
  await mkdir(directory, { recursive: true });
  const sheets: string[] = [];
  for (let start = 0; start < candidates.length; start += PER_SHEET) {
    const group = candidates.slice(start, start + PER_SHEET);
    const rows = Math.ceil(group.length / COLUMNS);
    const layers: { input: Buffer; left: number; top: number }[] = [];
    for (const [index, candidate] of group.entries()) {
      const left = (index % COLUMNS) * TILE,
        top = Math.floor(index / COLUMNS) * (TILE + LABEL);
      try {
        const { image, label } = await tile(project, candidate);
        layers.push({ input: label, left, top }, { input: image, left, top: top + LABEL });
      } catch {
        /* unreadable frame: the tile stays blank and the AI reports it as no product/no text */
      }
    }
    const file = path.join(directory, `sheet-${sheets.length + 1}.png`);
    await sharp({
      create: { width: COLUMNS * TILE, height: rows * (TILE + LABEL), channels: 3, background: "#cccccc" },
    })
      .composite(layers)
      .png()
      .toFile(file);
    sheets.push(file);
  }
  return sheets;
}

export function parseVerdicts(result: any, count: number): TriageVerdict[] {
  const items = result?.items;
  if (!Array.isArray(items)) throw Error("A classificação não devolveu a lista de imagens.");
  const verdicts = new Map<number, TriageVerdict>();
  for (const item of items) {
    const n = Number(item?.n);
    if (!Number.isInteger(n) || n < 1 || n > count || verdicts.has(n)) continue;
    if (typeof item.product !== "boolean" || typeof item.foreignText !== "boolean") continue;
    verdicts.set(n, { n, product: item.product, foreignText: item.foreignText, ...(item.hero === true ? { hero: true } : {}), reason: String(item.reason ?? "").slice(0, 200) });
  }
  const missing = Array.from({ length: count }, (_, i) => i + 1).filter((n) => !verdicts.has(n));
  if (missing.length) throw Error(`A classificação não respondeu às imagens ${missing.join(", ")}.`);
  return [...verdicts.values()].sort((a, b) => a.n - b.n);
}

/** Classifies the downloaded images in one AI call (or from the cache). Moves nothing. */
export async function classifyDownloadedMedia(options: {
  project: string;
  cacheDir: string;
  productName: string;
  locale: string;
  currency: string;
  productImage?: string;
  prompt: (context: string) => Promise<string>;
  schema: string;
  task: TriageTask;
}) {
  const { project, cacheDir } = options;
  const { candidates, skipped } = await triageCandidates(project);
  if (!candidates.length) return { verdicts: [] as TriageVerdict[], skipped, usage: null, cached: false, candidates };
  const key = sha(
    JSON.stringify({
      v: TRIAGE_VERSION,
      hashes: candidates.map((c) => c.hash),
      locale: options.locale,
      currency: options.currency,
      product: options.productName,
      reference: options.productImage ? sha(options.productImage) : "",
    }),
  ).slice(0, 24);
  await mkdir(cacheDir, { recursive: true });
  const cacheFile = path.join(cacheDir, `result-${key}.json`);
  try {
    const verdicts = parseVerdicts(JSON.parse(await readFile(cacheFile, "utf8")), candidates.length);
    return { verdicts, skipped, usage: null, cached: true, candidates };
  } catch {
    /* not classified yet */
  }
  const sheetDir = path.join(cacheDir, `sheets-${key}`);
  const sheets = await buildContactSheets(project, candidates, sheetDir);
  const images = [...sheets];
  if (options.productImage?.startsWith("data:image/")) {
    const reference = path.join(sheetDir, "reference.png");
    await sharp(Buffer.from(options.productImage.split(",")[1], "base64"))
      .resize(512, 512, { fit: "inside" })
      .png()
      .toFile(reference);
    images.push(reference);
  }
  const context = JSON.stringify({
    PRODUCT: options.productName,
    LANGUAGE: languageName(options.locale),
    LOCALE: options.locale,
    CURRENCY: options.currency,
    TILES: candidates.length,
    SHEETS: sheets.length,
    REFERENCE:
      images.length > sheets.length
        ? "The last attached image is a photo of the product (reference only, not a tile)."
        : "none",
  });
  const response = await options.task(await options.prompt(context), sheetDir, options.schema, false, undefined, images, 10);
  const verdicts = parseVerdicts(response.result, candidates.length);
  await writeFile(cacheFile, JSON.stringify({ items: verdicts }, null, 2));
  return { verdicts, skipped, usage: response.usage, cached: false, candidates };
}

/**
 * Moves the images that need editing into the generator folders. Only one copy of each
 * image moves: section 4 maps edits by hash to every page that uses it, so duplicates
 * are edited (and paid) once. Never overwrites a file already in generator.
 */
export async function moveToGenerator(project: string, candidates: TriageCandidate[], verdicts: TriageVerdict[]) {
  const moved: { path: string; from: string; product: boolean; foreignText: boolean; hero?: boolean; reason: string }[] = [];
  for (const verdict of verdicts) {
    if (!verdict.product && !verdict.foreignText) continue;
    const candidate = candidates[verdict.n - 1];
    for (const from of candidate.files) {
      const [page, , name] = from.split("/");
      const target = `${page}/generator/${name}`;
      try {
        await access(path.join(project, target));
        continue;
      } catch {
        /* free name */
      }
      try {
        await rename(path.join(project, from), path.join(project, target));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw error;
      }
      moved.push({ path: target, from, product: verdict.product, foreignText: verdict.foreignText, ...(verdict.hero === true ? { hero: true } : {}), reason: verdict.reason });
      break;
    }
  }
  return moved;
}
