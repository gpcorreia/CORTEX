import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { access, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { convertProjectVideosToGifs } from "../backend/tools/videos.js";

const ffmpeg = createRequire(import.meta.url)("ffmpeg-static") as string;
function run(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpeg, args, { windowsHide: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(Error(`FFmpeg: ${code}`)),
    );
  });
}

test("Downloaded MP4 is converted locally to a complete animated GIF under 5 MB and archived", async () => {
  const project = await mkdtemp(path.join(os.tmpdir(), "video-gif-"));
  const relative = "advertorial/copy/example.mp4";
  const source = path.join(project, relative);
  try {
    await mkdir(path.dirname(source), { recursive: true });
    await run([
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=12:duration=1.5",
      "-pix_fmt",
      "yuv420p",
      source,
    ]);
    const report = await convertProjectVideosToGifs(project, [
      { original: relative, format: "mp4" },
    ]);
    assert.deepEqual(report.failures, []);
    assert.equal(report.converted.length, 1);
    const converted = report.converted[0];
    const bytes = await readFile(path.join(project, converted.output));
    const metadata = await sharp(bytes, { animated: true }).metadata();
    assert.equal(metadata.format, "gif");
    assert.ok((metadata.pages ?? 0) > 1);
    assert.ok(bytes.length <= 5 * 1024 * 1024);
    await access(path.join(project, converted.archivedOriginal));
    await assert.rejects(access(source));
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});
