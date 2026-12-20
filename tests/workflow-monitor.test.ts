import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  access,
  rm,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { importGeneratedImage } from "../backend/tools/images.js";
import { saveInputs, validateInputs } from "../backend/services/inputs.js";
import {
  startDownload,
  getMediaJob,
  type JobPaths,
  type MediaDependencies,
} from "../backend/services/mediaJobs.js";
import {
  prepareBrand,
  chooseBrandName,
  saveCustomBrandName,
  createBrandFromChosenName,
  normalizeBrandName,
  reviewBrandDraft,
  getBrandState,
  isBrandBusy,
  approveBrand,
  type BrandDependencies,
  type BrandState,
} from "../backend/services/branding.js";
import {
  validateWorkflowMedia,
  workflowView,
} from "../backend/services/workflowMonitor.js";
import { workspaceRoot } from "../backend/config.js";
import { downloadMedia } from "../backend/services/mediaCollector.js";
const id = "c".repeat(24),
  png = await sharp({
    create: { width: 8, height: 8, channels: 4, background: "#abcdef" },
  })
    .png()
    .toBuffer(),
  webp = await sharp(png).webp({ lossless: true }).toBuffer();
const masterPng = await sharp(png).extend({ top: 252, bottom: 252, left: 252, right: 252, background: "#00000000" }).png().toBuffer();
const base = {
  competitors: [
    {
      advertorialUrl: "https://example.com/article",
      salesPageUrl: "https://example.com/product",
    },
  ],
  createBrand: false,
  locale: "nl-NL",
  currency: "EUR",
  productImage: null as string | null,
};
function fixturePaths(root: string): JobPaths {
  return {
    root: workspaceRoot,
    inputsDir: path.join(root, "inputs"),
    stateDir: path.join(root, "workflows"),
    projectsDir: path.join(root, "projects"),
  };
}
const mediaDeps: MediaDependencies = {
  discover: async () => ({
    title: "Soap",
    heading: "Soap",
    assets: [
      {
        url: "https://example.com/a.png",
        width: 400,
        height: 400,
        role: "product",
      },
    ],
  }),
  download: (project, page, candidates, progress) =>
    downloadMedia(
      project,
      page,
      candidates,
      progress,
      (async () =>
        new Response(png, {
          headers: { "content-type": "image/png" },
        })) as typeof fetch,
    ),
};
async function wait<T>(read: () => Promise<T>, done: (value: T) => boolean) {
  for (let i = 0; i < 300; i++) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("Timed out");
}
test("Branding requires a photo; no branding remains optional", () => {
  assert.throws(
    () => validateInputs({ ...base, createBrand: true }),
    /fotografia/,
  );
  assert.equal(validateInputs(base).productImage, null);
  assert.ok(
    validateInputs({
      ...base,
      createBrand: true,
      symbol: false,
      productImage: "data:image/png;base64," + png.toString("base64"),
    }).productImage,
  );
});

test.skip("Legacy per-image retries are replaced by one explicit batch retry", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "workflow-independent-"));
  const paths = { ...fixturePaths(root), root };
  const project = path.join(paths.projectsDir, "fixture-nl-nl");
  const hash = (value: Buffer | string) =>
    createHash("sha256").update(value).digest("hex");
  try {
    for (const directory of [
      "brand",
      "content/copy",
      "content/generator",
      "advertorial/generator",
    ])
      await mkdir(path.join(project, directory), { recursive: true });
    await mkdir(path.join(root, "agents/prompts"), { recursive: true });
    await writeFile(
      path.join(root, "agents/prompts/02-brand-and-media.md"),
      await readFile(
        path.join(workspaceRoot, "agents/prompts/02-brand-and-media.md"),
      ),
    );
    const inputs = validateInputs({
      ...base,
      createBrand: true,
      productImage: "data:image/png;base64," + png.toString("base64"),
    });
    await saveInputs(paths.inputsDir, id, inputs);
    await mkdir(paths.stateDir, { recursive: true });
    await writeFile(
      path.join(paths.stateDir, id + ".json"),
      JSON.stringify({
        productId: id,
        status: "approved",
        projectPath: project,
      }),
    );
    const logo = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="20" height="20" fill="green"/></svg>',
    );
    await writeFile(path.join(project, "brand/logo-r1.svg"), logo);
    await writeFile(path.join(project, "brand/product-master-r1.webp"), webp);
    const other = await sharp({
      create: { width: 8, height: 8, channels: 4, background: "#112233" },
    })
      .webp({ lossless: true })
      .toBuffer();
    const gif = await sharp([webp, other], { join: { animated: true } })
      .gif({ delay: [90, 170], loop: 2 })
      .toBuffer();
    const selection: BrandState["selection"] = [];
    for (const [name, bytes, animated, action] of [
      ["animation.gif", gif, true, "replace"],
      ["bad.png", png, false, "replace"],
      ["good.png", png, false, "replace"],
      ["keep.png", png, false, "keep"],
    ] as const) {
      const file = `content/generator/${name}`,
        source = `content/copy/${name}`;
      await writeFile(path.join(project, file), bytes);
      await writeFile(path.join(project, source), bytes);
      selection.push({
        path: file,
        source,
        hash: hash(bytes),
        animated,
        frameCount: animated ? 2 : 1,
        format: animated ? "gif" : "png",
        action,
        status: "pending",
      });
    }
    const state: BrandState = {
      productId: id,
      status: "needs_attention",
      revision: 1,
      brandName: "Testora",
      logo: "brand/logo-r1.svg",
      master: "brand/product-master-r1.webp",
      bundleQuantities: [1],
      bundles: [{ quantity: 1, path: "brand/existing-pack.webp" }],
      selection,
      inputHash: hash(JSON.stringify(inputs)),
      message: "Pending",
      notes: [],
      usage: null,
      approvedAt: new Date().toISOString(),
      approvedHashes: { logo: hash(logo), master: hash(webp) },
      updatedAt: new Date().toISOString(),
    };
    await mkdir(path.join(root, "branding"));
    await writeFile(
      path.join(root, "branding", id + ".json"),
      JSON.stringify(state),
    );
    const calls: string[] = [];
    const generatedDir = path.join(root, "generated_images");
    await mkdir(generatedDir);
    await rm(path.join(project, "content/copy/good.png"));
    let fail = true;
    const deps: BrandDependencies = {
      importImage: (source, target, reference) =>
        importGeneratedImage(source, target, reference, [generatedDir]),
      bundles: async () => {
        throw Error("Approved bundles must be reused");
      },
      task: async (prompt, cwd, schema, writable) => {
        assert.ok(!schema.endsWith("animation-plan.schema.json"), "No AI animation planning");
        const edits = JSON.parse(
          prompt.split("\nData: ")[1].split("\nTranslation reference:")[0],
        ).EDITS;
        assert.equal(
          edits.length,
          1,
          "Each task must contain only one image/frame",
        );
        const edit = edits[0];
        assert.equal(edit.authorizedAttempt, true);
        assert.ok(edit.attemptNumber >= 1);
        if (cwd === project) {
          assert.ok(prompt.includes("approved-logo-"));
          assert.equal(
            createHash("sha256")
              .update(await readFile(edit.source))
              .digest("hex"),
            edit.sourceHash,
          );
        }
        calls.push(edit.path);
        if (edit.path.endsWith("bad.png") && fail)
          throw Error("This image failed");
        assert.ok(prompt.includes("output paths"));
        if (cwd !== project) {
          await access(
            path.join(project, "content/generator/bad-branded-r1.webp"),
          );
          await access(
            path.join(project, "content/generator/good-branded-r1.webp"),
          );
          const dot = await sharp({
            create: { width: 1, height: 1, channels: 4, background: "#ff0000" },
          })
            .png()
            .toBuffer();
          await writeFile(
            edit.outputTarget,
            await sharp(await readFile(edit.source))
              .composite([{ input: dot, top: 0, left: 0 }])
              .webp({ lossless: true })
              .toBuffer(),
          );
        } else if (edit.path.endsWith("good.png")) {
          const nativeOutput = path.join(generatedDir, "native-good.png");
          await writeFile(nativeOutput, png);
          return {
            result: {
              summary: "Generated native PNG",
              edits: [
                { path: edit.path, output: nativeOutput, status: "completed" },
              ],
              notes: [],
            },
            usage: null,
          };
        } else await writeFile(edit.outputTarget, webp);
        return {
          result: {
            summary: "Done",
            edits: [
              {
                path: edit.path,
                output: edit.outputTarget,
                status: "completed",
              },
            ],
            notes: [],
          },
          usage: null,
        };
      },
    };
    await approveBrand(id, [1], paths, deps, true);
    let result = await wait(
      () => getBrandState(id, paths),
      (b) => b?.status === "needs_attention",
    );
    assert.deepEqual(calls, [
      "content/generator/bad.png",
      "content/generator/good.png",
    ]);
    assert.deepEqual(
      await readFile(path.join(project, "content/copy/good.png")),
      png,
    );
    assert.equal(
      result?.selection.find((a) => a.path.endsWith("good.png"))?.status,
      "completed",
    );
    assert.equal(result?.selection.find((a) => a.animated)?.status, "pending");
    fail = false;
    await approveBrand(id, [1], paths, deps, true);
    result = await wait(
      () => getBrandState(id, paths),
      (b) => b?.status === "completed" || b?.status === "needs_attention",
    );
    assert.equal(result?.status, "completed", JSON.stringify(result?.notes));
    assert.equal(
      calls.filter((p) => p.endsWith("good.png")).length,
      1,
      "Completed image must not be generated again",
    );
    assert.ok(
      calls
        .slice(3)
        .every((p) => p.endsWith(".webp") && p.includes("animation-r1-")),
    );
    assert.deepEqual(
      await readFile(path.join(project, "content/generator/keep.png")),
      png,
    );
    assert.deepEqual(
      (
        await sharp(
          await readFile(
            path.join(project, "content/generator/animation-branded-r1.gif"),
          ),
          { animated: true },
        ).metadata()
      ).delay,
      [90, 170],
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
test("Two different downloads run concurrently while the same product is protected", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "workflow-parallel-")),
    paths = fixturePaths(root),
    other = "d".repeat(24);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const deps = {
    ...mediaDeps,
    discover: async (url: string) => {
      await gate;
      return mediaDeps.discover(url);
    },
  };
  try {
    for (const product of [id, other])
      await saveInputs(paths.inputsDir, product, base);
    await startDownload(id, paths, deps, "One");
    await startDownload(other, paths, deps, "Two");
    assert.equal((await getMediaJob(id, paths))?.status, "running");
    assert.equal((await getMediaJob(other, paths))?.status, "running");
    await assert.rejects(() => startDownload(id, paths, deps), /já tem/);
    release();
    for (const product of [id, other])
      await wait(
        () => getMediaJob(product, paths),
        (j) => j?.status === "awaiting_review",
      );
  } finally {
    release();
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 100,
    });
  }
});
test("Without branding, media validation skips AI and does not require generator files", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "workflow-skip-")),
    paths = fixturePaths(root);
  try {
    await saveInputs(paths.inputsDir, id, base);
    await startDownload(id, paths, mediaDeps, "Soap");
    await wait(
      () => getMediaJob(id, paths),
      (j) => j?.status === "awaiting_review",
    );
    await saveInputs(paths.inputsDir, id, { ...base, currency: "USD" });
    assert.equal((await getMediaJob(id, paths))?.inputsChanged, false);
    const view = await validateWorkflowMedia(id, paths, {
      task: async () => {
        throw Error("AI must not be called");
      },
      bundles: async () => {
        throw Error("Bundles must not be called");
      },
    });
    assert.equal(view?.stages[2].status, "skipped");
    assert.equal(view?.status, "ready");
    await saveInputs(paths.inputsDir, id, {
      ...base,
      competitors: [
        {
          advertorialUrl: "https://new.example.com/article",
          salesPageUrl: "https://new.example.com/product",
        },
      ],
    });
    assert.equal((await workflowView(id, paths))?.stages[1].status, "ready");
    await assert.rejects(
      () => validateWorkflowMedia(id, paths),
      /links ou o mercado/,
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
test("A custom name is saved without AI; explicit creation uses that exact name and skips suggestions", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "workflow-custom-name-")),
    paths = fixturePaths(root);
  try {
    await saveInputs(paths.inputsDir, id, {
      ...base,
      createBrand: true,
      symbol: false,
      productImage: "data:image/png;base64," + png.toString("base64"),
    });
    await startDownload(id, paths, mediaDeps, "Joint care");
    const media = await wait(
      () => getMediaJob(id, paths),
      (m) => m?.status === "awaiting_review",
    );
    const project = media!.projectPath!;
    await writeFile(path.join(project, "content/generator/selected.png"), png);
    let calls = 0;
    const deps: BrandDependencies = {
      bundles: async (_project, _master, quantities) =>
        quantities.map((quantity) => ({ quantity, path: `brand/pack-${quantity}-r1.webp` })),
      task: async (prompt, cwd, schema) => {
        calls++;
        assert.ok(
          schema.endsWith("branding-result.schema.json"),
          "Must skip name suggestions entirely",
        );
        assert.ok(prompt.includes("Artroviva"));
        assert.ok(prompt.includes("MASTER_TARGET"));
        const bundleData = JSON.parse(prompt.split("\nData: ")[1]);
        assert.deepEqual(bundleData.BUNDLE_TARGETS.map((b: { quantity: number }) => b.quantity), [1, 3]);
        assert.ok(bundleData.BUNDLE_TARGETS.every((b: { target: string }) => b.target.includes(".media-work")));
        assert.ok(prompt.includes("real opaque background"));
        assert.ok(prompt.includes("genuinely unbranded"));
        assert.ok(prompt.includes("Do not create, draw or include any icon"));
        assert.ok(prompt.includes("user-uploaded product photograph"));
        assert.ok(prompt.includes("reference-r1.webp"));
        await writeFile(
          path.join(cwd, "brand/logo.svg"),
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 24"><text x="2" y="18" font-size="18">Artroviva</text><text x="125" y="8" font-size="6">&#8482;</text></svg>',
        );
        // Image tools may return valid PNG bytes even when the requested target
        // uses a .webp suffix; the server must normalize before validation.
        await writeFile(path.join(cwd, "brand/product-master-r1.webp"), masterPng);
        return {
          result: {
            status: "completed",
            brandName: "Artroviva",
            logo: "brand/logo.svg",
            notes: [],
          },
          usage: null,
        };
      },
    };
    await validateWorkflowMedia(id, paths, deps, " Artroviva™ ");
    let state = (await getBrandState(id, paths))!;
    assert.equal(calls, 0);
    assert.equal(state.status, "awaiting_brand_creation");
    assert.equal(state.brandName, "Artroviva");
    assert.equal(state.nameSource, "user");
    assert.equal(
      (await workflowView(id, paths))?.stages[2].status,
      "pending_validation",
    );
    await saveCustomBrandName(id, "Artroviva", paths);
    assert.equal(calls, 0);
    await assert.rejects(
      () => saveCustomBrandName(id, "<script>", paths),
      /uma ou duas palavras/,
    );
    assert.equal(normalizeBrandName("Artroviva™™"), "Artroviva");
    assert.equal(normalizeBrandName("  Artroviva   Care™  "), "Artroviva Care");
    assert.throws(() => normalizeBrandName("Uma Marca Longa"), /uma ou duas palavras/);
    await createBrandFromChosenName(id, paths, deps, [1, 3]);
    state = (await wait(
      () => getBrandState(id, paths),
      (s) => s?.status === "awaiting_approval" || s?.status === "failed",
    ))!;
    assert.equal(state.status, "awaiting_approval", state.message);
    assert.equal(state.brandName, "Artroviva");
    assert.deepEqual(state.bundleQuantities, [1, 3]);
    assert.equal(calls, 1);
    assert.equal(
      (
        await sharp(
          await readFile(path.join(project, "brand/product-master-r1.webp")),
        ).metadata()
      ).format,
      "webp",
    );
    await assert.rejects(
      () => createBrandFromChosenName(id, paths, deps, [1]),
      /Guarda primeiro/,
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

test("Names, artifact approval and one batch call keep AI separate from server validation", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "workflow-batch-")), paths = fixturePaths(root);
  let calls = 0;
  try {
    await saveInputs(paths.inputsDir, id, { ...base, createBrand: true,
      productImage: "data:image/png;base64," + png.toString("base64") });
    await startDownload(id, paths, mediaDeps, "Joint care");
    const media = await wait(() => getMediaJob(id, paths), (m) => m?.status === "awaiting_review");
    const project = media!.projectPath!;
    await writeFile(path.join(project, "content/generator/selected.png"), png);
    await writeFile(path.join(project, "advertorial/generator/keep.webp"), webp);
    const deps: BrandDependencies = {
      bundles: async (_project, _master, quantities) =>
        quantities.map((quantity) => ({ quantity, path: `brand/pack-${quantity}-r1.webp` })),
      task: async (prompt, cwd, schema) => {
        calls++;
        if (schema.endsWith("brand-names.schema.json")) {
          assert.equal(calls, 1);
          return { result: { options: [
            { name: "Testora", kind: "product_adaptation", reason: "Product" },
            { name: "Dermia", kind: "creative_related", reason: "Related" },
            { name: "Luvia", kind: "creative_related", reason: "Related" },
          ] }, usage: null };
        }
        if (schema.endsWith("branding-result.schema.json")) {
          assert.equal(calls, 2);
          assert.ok(prompt.includes("LOGO_TARGET"));
          assert.ok(prompt.includes("MASTER_TARGET"));
          await writeFile(
            path.join(cwd, "brand/logo.svg"),
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 24"><text x="2" y="18" font-size="18">Testora</text><text x="105" y="8" font-size="6">&#8482;</text></svg>',
          );
          await writeFile(path.join(cwd, "brand/product-master-r1.webp"), masterPng);
          return { result: { status: "completed", brandName: "Testora", logo: "brand/logo.svg", notes: [] }, usage: null };
        }
        assert.equal(calls, 3);
        assert.ok(schema.endsWith("brand-batch.schema.json"));
        const data = JSON.parse(prompt.split("\nData: ")[1].split("\nTranslation reference:")[0]);
        assert.equal(data.BRAND_NAME, "Testora");
        assert.equal(data.EDITS.length, 2);
        for (const edit of data.EDITS) {
          assert.equal(typeof edit.outputTarget, "string");
          assert.notEqual(path.resolve(edit.outputTarget), path.resolve(project, edit.path));
          assert.notEqual(path.resolve(edit.outputTarget), path.resolve(edit.source));
          assert.ok(path.resolve(edit.outputTarget).startsWith(path.resolve(project) + path.sep));
          assert.ok(edit.outputTarget.includes(".media-work"));
          assert.ok(edit.outputTarget.includes("brand-batch-r1"));
        }
        assert.ok(prompt.includes("Never overwrite, rename, delete or otherwise modify path or source"));
        assert.ok(prompt.includes("14. Use local quotation marks"));
        for (const edit of data.EDITS)
          if (!edit.path.includes("keep"))
            await writeFile(edit.outputTarget, webp);
        return { result: { edits: data.EDITS.map((image: any) => ({
          path: image.path, status: image.path.includes("keep") ? "keep" : "completed",
          output: image.path.includes("keep") ? null : image.outputTarget,
        })), notes: [] }, usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5 } };
      },
      importImage: async (source, target) => { await writeFile(target, await readFile(source)); },
    };
    await validateWorkflowMedia(id, paths, deps);
    await wait(() => getBrandState(id, paths), (s) => s?.status === "awaiting_name_choice");
    assert.equal(calls, 1);
    await access(path.join(project, "content/generator/selected.png"));
    await chooseBrandName(id, "1", paths, deps);
    let chosen = await getBrandState(id, paths);
    assert.equal(chosen?.status, "awaiting_brand_creation");
    assert.equal(calls, 1, "Choosing a name must not call AI");
    await createBrandFromChosenName(id, paths, deps, [1, 3]);
    await wait(() => getBrandState(id, paths), (s) => s?.status === "awaiting_approval" && !isBrandBusy(id));
    assert.equal(calls, 2);
    await approveBrand(id, [1, 3], paths, deps);
    const done = await wait(() => getBrandState(id, paths), (s) => ["completed", "failed", "needs_attention"].includes(s?.status ?? ""));
    assert.equal(done?.status, "completed", done?.message ?? "Missing state");
    assert.equal(calls, 3);
    assert.equal(done?.status, "completed");
    await access(path.join(project, "content/generator/selected-branded-r1.webp"));
    assert.deepEqual(await readFile(path.join(project, "advertorial/generator/keep.webp")), webp);
    assert.deepEqual(await readFile(path.join(project, done!.selection.find((a) => a.path.endsWith("selected.png"))!.source)), png);
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); }
});
