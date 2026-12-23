import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

// The user's limit for a converted competitor video (2026-12-18): 7 MB.
const MAX_GIF_BYTES = 7 * 1024 * 1024;
const require = createRequire(import.meta.url);

// Video conversion must not prevent unrelated HTTP endpoints from starting.
function ffmpegBinary(): string {
  let binary: string | null;
  try {
    binary = require("ffmpeg-static") as string | null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND") throw error;
    throw new Error("FFmpeg local não está instalado. Instala as dependências com npm ci antes de converter vídeos.", { cause: error });
  }
  if (!binary) throw Error("FFmpeg local não está disponível nesta plataforma.");
  return binary;
}
const profiles = [
  { width: 720, fps: 15, colours: 192, dither: 3 },
  { width: 600, fps: 12, colours: 160, dither: 3 },
  { width: 520, fps: 10, colours: 128, dither: 4 },
  { width: 440, fps: 8, colours: 96, dither: 4 },
  { width: 360, fps: 6, colours: 64, dither: 5 },
  { width: 300, fps: 5, colours: 48, dither: 5 },
  { width: 240, fps: 4, colours: 32, dither: 5 },
];

export interface VideoGifConversion {
  source: string;
  output: string;
  archivedOriginal: string;
  sourceHash: string;
  hash: string;
  width: number;
  height: number;
  frameCount: number;
  size: number;
}
export interface VideoGifReport {
  converted: VideoGifConversion[];
  failures: string[];
}

function runFfmpeg(args: string[]) {
  const ffmpegPath = ffmpegBinary();
  return new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegPath, args, {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let error = "";
    child.stderr.on("data", (chunk: Buffer) => {
      error = (error + chunk.toString()).slice(-6000);
    });
    child.once("error", reject);
    child.once("close", (code: number | null) =>
      code === 0
        ? resolve()
        : reject(Error(`FFmpeg terminou com código ${code}. ${error}`)),
    );
  });
}

export async function convertVideoToGif(
  source: string,
  destination: string,
  maxBytes = MAX_GIF_BYTES,
) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "cortex-video-gif-"));
  try {
    let selected = "";
    for (const [index, profile] of profiles.entries()) {
      const output = path.join(temporary, `profile-${index}.gif`);
      const filter =
        `fps=${profile.fps},scale='min(${profile.width},iw)':-2:flags=lanczos,` +
        `split[a][b];[a]palettegen=max_colors=${profile.colours}:stats_mode=diff[p];` +
        `[b][p]paletteuse=dither=bayer:bayer_scale=${profile.dither}:diff_mode=rectangle`;
      await runFfmpeg([
        "-y",
        "-i",
        source,
        "-an",
        "-vf",
        filter,
        "-loop",
        "0",
        output,
      ]);
      if ((await stat(output)).size <= maxBytes) {
        selected = output;
        break;
      }
    }
    if (!selected)
      throw Error("Não foi possível comprimir a animação completa para menos de 7 MB.");
    await mkdir(path.dirname(destination), { recursive: true });
    await rename(selected, destination);
    const bytes = await readFile(destination);
    const metadata = await sharp(bytes, {
      animated: true,
      limitInputPixels: false,
    }).metadata();
    if (metadata.format !== "gif" || (metadata.pages ?? 1) < 2)
      throw Error("O resultado não é um GIF animado válido.");
    return {
      bytes,
      width: metadata.width!,
      height: metadata.pageHeight ?? metadata.height!,
      frameCount: metadata.pages!,
    };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

/** Converts downloaded videos to GIF and recompresses GIFs above 7 MB; originals are archived byte-for-byte. */
export async function convertProjectVideosToGifs(
  project: string,
  videos: { original: string; format: string }[],
): Promise<VideoGifReport> {
  const report: VideoGifReport = { converted: [], failures: [] };
  for (const video of videos) {
    const relativeSource = video.original.replaceAll("\\", "/");
    const bigGif =
      video.format === "gif" &&
      (await stat(path.resolve(project, relativeSource)).then((s) => s.size > MAX_GIF_BYTES, () => false));
    if (!["mp4", "webm"].includes(video.format) && !bigGif) continue;
    try {
      if (!/^(?:advertorial|content)\/copy\/[a-z0-9_.() -]+$/i.test(relativeSource))
        throw Error("Caminho de vídeo inválido.");
      const source = path.resolve(project, relativeSource);
      if (!source.startsWith(path.resolve(project) + path.sep))
        throw Error("Vídeo fora do projeto.");
      const sourceBytes = await readFile(source);
      const parsed = path.parse(source);
      const destination = path.join(parsed.dir, parsed.name + ".gif");
      // A GIF is recompressed beside itself and replaces the source only after archiving.
      const working = bigGif ? path.join(parsed.dir, "." + parsed.name + ".compressing.gif") : destination;
      const result = await convertVideoToGif(source, working);
      const archive = path.join(
        project,
        "content/originals",
        path.dirname(relativeSource),
        path.basename(source),
      );
      await mkdir(path.dirname(archive), { recursive: true });
      await writeFile(archive, sourceBytes, { flag: "wx" }).catch(async (error) => {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if (!(await readFile(archive)).equals(sourceBytes))
          throw Error("Já existe um original diferente no arquivo.");
      });
      if (!(await readFile(source)).equals(sourceBytes))
        throw Error("O vídeo mudou durante a conversão.");
      if (bigGif) await rename(working, destination);
      else await unlink(source);
      const relativeOutput = path
        .relative(project, destination)
        .split(path.sep)
        .join("/");
      const relativeArchive = path
        .relative(project, archive)
        .split(path.sep)
        .join("/");
      report.converted.push({
        source: relativeSource,
        output: relativeOutput,
        archivedOriginal: relativeArchive,
        sourceHash: createHash("sha256").update(sourceBytes).digest("hex"),
        hash: createHash("sha256").update(result.bytes).digest("hex"),
        width: result.width,
        height: result.height,
        frameCount: result.frameCount,
        size: result.bytes.length,
      });
    } catch (error) {
      if (bigGif) {
        const parsed = path.parse(path.resolve(project, relativeSource));
        await rm(path.join(parsed.dir, "." + parsed.name + ".compressing.gif"), { force: true });
      }
      report.failures.push(`${relativeSource}: ${(error as Error).message}`);
    }
  }
  return report;
}
