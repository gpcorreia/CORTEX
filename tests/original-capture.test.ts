import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import {
  captureOriginalSite,
  deriveOriginalPreview,
  compareImages,
} from "../backend/services/originalCapture.js";
import { convertProjectImagesToWebp } from "../backend/tools/images.js";
import express from "express";
import { downloadCaptureFile } from "../backend/controllers/downloadCapture.controller.js";
import { startDownload, getMediaJob } from "../backend/services/mediaJobs.js";
import { saveInputs } from "../backend/services/inputs.js";

test("complete archive isolates mobile navigation, preserves CSS imports/small assets, keeps raw HTML inert and compares replay", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "original-capture-test-"));
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="red"/></svg>';
  let visits = 0;
  const server = createServer((req, res) => {
    if (req.url === "/site.css") {
      res.setHeader("content-type", "text/css");
      return res.end(
        '@import "nested.css"; :root{--accent:rgb(10,20,30)} body{margin:0;color:var(--accent);font-family:Arial} .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:20px}.tag::before{content:"•";color:red}@media(max-width:600px){.grid{grid-template-columns:1fr}}',
      );
    }
    if (req.url === "/nested.css") {
      res.setHeader("content-type", "text/css");
      return res.end("h1{font-size:24px;margin:12px} .spacer{height:1100px}");
    }
    if (req.url === "/small.svg") {
      res.setHeader("content-type", "image/svg+xml");
      return res.end(svg);
    }
    if (req.url === "/missing.png") {
      res.writeHead(404);
      return res.end();
    }
    res.setHeader("content-type", "text/html");
    visits++;
    res.end(
      '<!doctype html><html><head><link rel="stylesheet" href="/site.css"></head><body><header>Header</header><main><h1>Original language</h1><div class="grid"><div class="tag">First</div><div>Second</div></div><img src="/small.svg" width="20" height="20"><select name="country"><option value="a">A</option><option value="b">B</option></select><details><summary>When does my order arrive?</summary><p>Hidden editorial answer</p></details><div class="spacer"></div></main><footer>Footer</footer><script>document.body.dataset.initialWidth=innerWidth;document.querySelector("main").insertAdjacentHTML("beforeend",innerWidth<600?"<p>Mobile only DOM</p>":"<p>Desktop only DOM</p>");document.querySelector("select").value="b";window.didRun=true;</script></body></html>',
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${(server.address() as any).port}/`;
    const r = await captureOriginalSite(url, {
      directory: root,
      interactions: true,
    });
    assert.equal(visits, 2);
    assert.ok(
      r.snapshots.mobile.nodes.some(
        (n) => n.tag === "P" && n.text === "Mobile only DOM",
      ),
    );
    assert.ok(
      !r.snapshots.desktop.nodes.some(
        (n) => n.tag === "P" && n.text === "Mobile only DOM",
      ),
    );
    assert.ok(
      (
        await readFile(path.join(root, "desktop/received.html"), "utf8")
      ).includes("<script>"),
    );
    const derived = await readFile(
      path.join(root, "desktop/preview.html"),
      "utf8",
    );
    assert.ok(!derived.includes("<script>"));
    assert.ok(derived.includes("<header"));
    assert.ok(derived.includes("<footer"));assert.match(derived,/<option[^>]*value="b"[^>]*selected|<option[^>]*selected[^>]*value="b"/);
    assert.ok(
      r.report.resources.some((x) => x.url.endsWith("small.svg") && !x.error),
    );
    assert.ok(r.report.resources.some((x) => x.url.endsWith("nested.css")));
    assert.equal(r.report.views.desktop.states.length, 1);
    assert.ok(
      r.report.views.desktop.comparison.ratio < 0.005,
      JSON.stringify(r.report.views.desktop.comparison),
    );
    assert.ok(
      r.report.views.mobile.comparison.ratio < 0.005,
      JSON.stringify(r.report.views.mobile.comparison),
    );
    assert.equal(r.report.status, "validated", JSON.stringify(r.report));
    assert.ok(r.capture?.responsive?.mobileHtml.includes("Mobile only DOM"));
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(root, { recursive: true, force: true });
  }
});

test("scoped conversions never touch previous brand, generator or ads images", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "scoped-download-"));
  try {
    const bytes = await sharp({
      create: { width: 24, height: 24, channels: 4, background: "#ff000080" },
    })
      .png()
      .toBuffer();
    for (const p of [
      "brand/master.png",
      "content/generator/approved.png",
      "ads/copy/1.png",
      "advertorial/copy/new.png",
    ]) {
      await mkdir(path.dirname(path.join(root, p)), { recursive: true });
      await writeFile(path.join(root, p), bytes);
    }
    const report = await convertProjectImagesToWebp(root, [
      "advertorial/copy/new.png",
    ]);
    assert.equal(report.converted.length, 1);
    for (const p of [
      "brand/master.png",
      "content/generator/approved.png",
      "ads/copy/1.png",
    ])
      assert.deepEqual(await readFile(path.join(root, p)), bytes);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("missing assets retain their element geometry and no broken icon", () => {
  const snapshot: any = {
    nodes: [{ id: "v1", rect: { x: 0, y: 0, width: 400, height: 200 } }],
    occurrences: [
      { node: "v1", kind: "image", currentSrc: "https://example.com/no.png" },
    ],
  };
  const derived = deriveOriginalPreview(
    '<html><head></head><body><img data-visual-node="v1" src="/no.png" onerror="alert(1)"></body></html>',
    "https://example.com",
    [],
    snapshot,
  );
  assert.match(derived.html, /width:400px;height:200px;visibility:hidden/);
  assert.ok(!derived.html.includes("onerror"));
  assert.equal(derived.missing.length, 1);
});

test("capture HTTP handler serves only derived previews/resources and denies raw archive", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "capture-route-")),
    id = "a".repeat(24),
    project = path.join(root, "projects/p");
  const directory = "funil/original-captures/competitor-1/content/revision";
  const paths = {
    root,
    inputsDir: path.join(root, "inputs"),
    stateDir: path.join(root, "state"),
    projectsDir: path.join(root, "projects"),
  };
  await mkdir(paths.stateDir, { recursive: true });
  await mkdir(path.join(project, directory, "desktop"), { recursive: true });
  await writeFile(
    path.join(project, directory, "desktop/preview.html"),
    "<html>safe</html>",
  );
  await writeFile(
    path.join(project, directory, "desktop/received.html"),
    "<script>unsafe()</script>",
  );
  await writeFile(
    path.join(paths.stateDir, id + ".json"),
    JSON.stringify({
      productId: id,
      status: "approved",
      projectPath: project,
      visualCaptures: [{ competitor: 1, page: "content", directory }],
    }),
  );
  const app = express();
  app.get(
    "/:id/:competitor/:page/:viewport/:artifact",
    downloadCaptureFile(paths),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as any).port}/${id}/1/content/desktop/`;
  try {
    const response = await fetch(base + "preview.html");
    assert.equal(response.status, 200);
    assert.ok(
      response.headers
        .get("content-security-policy")
        ?.includes("script-src 'none'"),
    );
    assert.equal((await fetch(base + "received.html")).status, 404);
    assert.equal((await fetch(base + "rendered.html")).status, 404);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(root, { recursive: true, force: true });
  }
});

test("real Download integration archives visual assets independently of editable selection and converts only collected files", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "download-integration-")),
    id = "b".repeat(24);
  const paths = {
    root,
    inputsDir: path.join(root, "inputs"),
    stateDir: path.join(root, "state"),
    projectsDir: path.join(root, "projects"),
  };
  const png = await sharp({
    create: { width: 400, height: 200, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  let imageRequests = 0;
  const server = createServer((req, res) => {
    if (req.url === "/photo.png") {
      imageRequests++;
      res.setHeader("content-type", "image/png");
      return res.end(png);
    }
    if (req.url === "/logo.svg") {
      res.setHeader("content-type", "image/svg+xml");
      return res.end(
        '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="red"/></svg>',
      );
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(
      '<!doctype html><meta charset="utf-8"><style>img{max-width:100%;height:auto}body{margin:0}</style><header><img src="/logo.svg" width="20" height="20">Brand</header><main><h1>Original</h1><img src="/photo.png" width="400" height="200"></main><footer>Footer</footer>',
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${(server.address() as any).port}/`;
    const prepared=await saveInputs(paths.inputsDir, id, {
      competitors: [{ advertorialUrl: null, salesPageUrl: url }],
      locale: "nl-NL",
      currency: "EUR",
      createBrand: false,
      productImage: null,
    },'Integration',paths.projectsDir);
    await readFile(path.join(prepared.projectPath,'inputs.json'));
    await startDownload(id, paths, undefined, "Integration");
    let job: any;
    for (let n = 0; n < 600; n++) {
      job = await getMediaJob(id, paths);
      if (job?.status !== "running") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(job.status, "awaiting_review", job.summary);
    assert.equal(job.projectPath,prepared.projectPath,'Download reuses the project prepared in Stage 1');
    assert.equal(job.assets.length, 1);
    assert.equal(job.assets[0].format, "webp");
    assert.equal(
      imageRequests,
      2,
      "Media selection reuses bytes from the two browser navigations",
    );
    assert.equal(job.visualCaptures.length, 1);
    assert.equal(job.visualCaptures[0].visualValidated, true);
    const archive = path.join(job.projectPath, job.visualCaptures[0].directory);
    const manifest = JSON.parse(
      await readFile(path.join(archive, "manifest.json"), "utf8"),
    );
    assert.ok(manifest.resources.some((r: any) => r.url.endsWith("/logo.svg")));
    assert.ok(
      (
        await readFile(path.join(archive, "desktop/preview.html"), "utf8")
      ).includes("<header"),
    );
    await readFile(
      path.join(job.projectPath, job.assets[0].downloadedOriginal),
    );
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(root, { recursive: true, force: true });
  }
});

test("inspectVisual keeps every computed and custom property of elements and pseudo-elements", async () => {
  const { chromium } = await import("playwright");
  const { inspectVisual } = await import("../backend/services/originalCapture.js");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.setContent(
      `<style>:root{--a:1px;--shared:.85}.over{--a:2px;--only-here:red}.pseudo::before{content:"x";--before-only:blue}.pseudo::after{--a:3px}</style>
       <div class="over"><span>one</span></div><p class="pseudo">two</p><p>three</p><p>four</p>`,
    );
    const snapshot = await inspectVisual(page);
    await page.evaluate("window.__name = (f) => f"); // tsx names inline helpers
    // Naive reference: enumerate every computed property, exactly as before the optimisation.
    const reference: Record<string, Record<string, string>[]> = await page.evaluate(() => {
      const custom = (e: Element, p?: string) => {
        const s = getComputedStyle(e, p),
          o: Record<string, string> = {};
        for (const k of Array.from(s).filter((k) => k.startsWith("--"))) o[k] = s.getPropertyValue(k);
        return o;
      };
      const out: Record<string, Record<string, string>[]> = {};
      for (const e of Array.from(document.querySelectorAll("*")))
        out[e.getAttribute("data-visual-node")!] = [custom(e), custom(e, "::before"), custom(e, "::after")];
      return out;
    });
    const pick = (o: Record<string, string>) =>
      Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith("--")));
    for (const node of snapshot.nodes)
      assert.deepEqual(
        [pick(node.style), pick(node.before), pick(node.after)].map((o) => JSON.stringify(o)),
        reference[node.id].map((o) => JSON.stringify(o)),
        node.id,
      );
    const over = snapshot.nodes.find((n) => n.style["--only-here"] !== undefined)!;
    assert.equal(over.style["--a"].trim(), "2px");
    const pseudo = snapshot.nodes.find((n) => n.before["--before-only"] !== undefined)!;
    assert.equal(pseudo.after["--a"].trim(), "3px");
    assert.equal(pseudo.style["--before-only"], undefined);
    // Equal styles are shared, yet each node still exposes its full object.
    const plain = snapshot.nodes.filter((n) => n.tag === "P" && !n.before["--before-only"]);
    assert.equal(plain.length, 2);
    assert.equal(plain[0].style, plain[1].style);
    assert.ok(Object.keys(plain[0].style).length > 57);
  } finally {
    await browser.close();
  }
});

test("same-document SVG symbols are neither fetched nor counted as missing resources", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "original-capture-symbol-"));
  let pageRequests = 0;
  const server = createServer((req, res) => {
    pageRequests++;
    res.setHeader("content-type", "text/html");
    res.end(
      `<!doctype html><html><body><svg style="display:none"><symbol id="icon-close" viewBox="0 0 10 10"><path d="M0 0L10 10"/></symbol></svg>
       <svg width="20" height="20"><use href="#icon-close"></use></svg><svg width="20" height="20"><use href="#not-defined"></use></svg></body></html>`,
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${(server.address() as any).port}/page`;
    const result = await captureOriginalSite(url, { directory: root, compare: false, interactions: false });
    assert.equal(pageRequests, 2, "one navigation per viewport, no re-request for #fragments");
    assert.deepEqual(result.report.resources.filter((r) => r.url.includes("#")), []);
    const symbols = result.snapshots.desktop.occurrences.filter((o) => o.kind === "svg-symbol");
    assert.equal(symbols.find((o) => o.url === "#icon-close")?.missing, undefined);
    assert.equal(symbols.find((o) => o.url === "#not-defined")?.missing, true);
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});
