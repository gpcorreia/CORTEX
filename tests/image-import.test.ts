import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { workspaceRoot } from "../backend/config.js";

test("Built-in tool outputs outside the project can be imported with dimensions and alpha preserved", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "image-import-"));
  try {
    const project = path.join(root, "project"),
      generated = path.join(root, "tool-output.png"),
      target = path.join(project, "brand/master.webp"),
      reference = path.join(root, "reference.webp");
    await mkdir(path.join(project, "brand"), { recursive: true });
    await writeFile(
      generated,
      await sharp({
        create: {
          width: 64,
          height: 64,
          channels: 4,
          background: { r: 240, g: 30, b: 10, alpha: 0.5 },
        },
      })
        .png()
        .toBuffer(),
    );
    await writeFile(
      reference,
      await sharp({
        create: {
          width: 32,
          height: 32,
          channels: 4,
          background: "transparent",
        },
      })
        .webp({ lossless: true })
        .toBuffer(),
    );
    const run = promisify(execFile),
      helper = path.join(workspaceRoot, "scripts/finalize-brand-image.mjs");
    await run(process.execPath, [helper, generated, target, reference], {
      cwd: project,
    });
    const output = await readFile(target),
      meta = await sharp(output).metadata();
    assert.equal(meta.format, "webp");
    assert.equal(meta.width, 32);
    assert.equal(meta.height, 32);
    assert.equal(meta.hasAlpha, true);
    await assert.rejects(
      () =>
        run(process.execPath, [helper, generated, target, reference], {
          cwd: project,
        }),
      /EEXIST/,
    );
    assert.deepEqual(
      await readFile(target),
      output,
      "An existing output must not be overwritten",
    );
    await assert.rejects(
      () =>
        run(
          process.execPath,
          [helper, generated, path.join(root, "outside.webp")],
          { cwd: project },
        ),
      /Target must be inside/,
    );
  } finally {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
  }
});
