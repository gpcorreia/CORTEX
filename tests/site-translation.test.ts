import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm, cp } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { parseHTML } from "linkedom";
import {
  sanitizeCapture,
  savePageCapture,
} from "../backend/services/funnelCapture.js";
import {
  validateBlock,
} from "../backend/services/funnelPreview.js";
import { renderComposedPage } from "../backend/services/templateComposition.js";
import { saveInputs } from "../backend/services/inputs.js";
import {
  startTranslation,
  getTranslationState,
  approveTranslation,
  translationInfo,
} from "../backend/services/siteTranslation.js";
import { workflowView } from "../backend/services/workflowMonitor.js";
import { workspaceRoot } from "../backend/config.js";
import { buildTranslationContext } from "../backend/services/translationContext.js";
import { isAiWorkQueued } from "../backend/services/branding.js";

const capture = () =>
  sanitizeCapture({
    url: "https://example.com/article",
    title: "Test",
    language: "en",
    css: '[data-funnel-node="n1"]{font-size:24px}',
    backgrounds: [],
    html: `<body><section data-funnel-node="n1"><h1>Stay <strong>bold</strong>!</h1><p>Do not tone this down.</p><p>Do not tone this down.</p><img src="https://example.com/hero.webp" alt="Product"><button onclick="fetch('https://evil.test')">Buy now</button><a href="javascript:alert(1)">Read more</a><script>alert(1)</script><iframe src="https://evil.test"></iframe></section></body>`,
  });
async function wait(id: string, paths: any, done: (state: any) => boolean) {
  for (let i = 0; i < 300; i++) {
    const state = await getTranslationState(id, paths);
    if (done(state) && !isAiWorkQueued("translation:" + id)) return state!;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("Timed out");
}

test("Capture strips active code, preserves text order and inline emphasis; renderer rejects structural injection", () => {
  const page = capture();
  assert.ok(!page.html.includes("<script"));
  assert.ok(!page.html.includes("onclick"));
  assert.ok(!page.html.includes("<iframe"));
  assert.equal(page.blocks[0].source, "Stay <strong>bold</strong>!");
  assert.equal(
    page.blocks.filter((b) => b.source === "Do not tone this down.").length,
    2,
  );
  assert.equal(page.media[0].url, "https://example.com/hero.webp");
  const translations = Object.fromEntries(
    page.blocks.map((b) => [b.id, b.source]),
  );
  translations[page.blocks[0].id] = "Blijf <strong>krachtig</strong>!";
  const html = renderComposedPage(page, translations, "nl-NL", {
    m1: "/api/local-image",
  });
  const doc = parseHTML(html).document;
  assert.equal(doc.querySelector("strong")?.textContent, "krachtig");
  assert.equal(
    doc.querySelector("img")?.getAttribute("src"),
    "/api/local-image",
  );
  assert.throws(
    () => validateBlock(page.blocks[0], "<script>alert(1)</script>"),
    /estrutura|ênfase/,
  );
  assert.throws(
    () =>
      validateBlock(
        page.blocks[0],
        'Blijf <strong onclick="alert(1)">krachtig</strong>!',
      ),
    /atributos/,
  );
});

test("Capture omits cart drawers, cookie dialogs and popups", () => {
  const page = sanitizeCapture({
    url: "https://example.com/article",
    title: "Article",
    language: "en",
    css: "",
    backgrounds: [],
    html: `<body>
      <main><h1>Main article</h1><button>Add to cart</button></main>
      <section id="shopify-pc__banner"><p>Cookie consent</p></section>
      <cart-drawer><p>Your cart is empty</p></cart-drawer>
      <kaching-cart><p>Checkout</p></kaching-cart>
      <div class="lai-popup-container"><p>Special offer</p></div>
      <div class="toasts"><p>Invisible notification layer</p></div>
      <div class="overlay-backdrop overlay-drawer"></div>
      <div class="drawer overlay-content" aria-hidden="true"><p>Hidden search drawer</p></div>
    </body>`,
  });
  assert.match(page.html, /Main article/);
  assert.match(page.html, /Add to cart/);
  assert.doesNotMatch(
    page.html,
    /Cookie consent|Your cart is empty|Special offer|Invisible notification layer|Hidden search drawer/,
  );

});

test("Translation accepts a sales page without an advertorial", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "optional-advertorial-translation-"));
  const id = "f".repeat(24);
  const paths = {
    root,
    inputsDir: path.join(root, "inputs"),
    stateDir: path.join(root, "workflows"),
    projectsDir: path.join(root, "projects"),
  };
  const project = path.join(paths.projectsDir, "fixture-nl-nl");
  try {
    await mkdir(project, { recursive: true });
    await cp(path.join(workspaceRoot,"funnelish-library"),path.join(root,"funnelish-library"),{recursive:true});
    await mkdir(paths.stateDir, { recursive: true });
    for (const dir of ["agents/prompts", "agents/references"])
      await mkdir(path.join(root, dir), { recursive: true });
    for (const file of [
      "agents/prompts/03-translation-execution.md",
      "agents/references/translation-prompt.md",
    ])
      await writeFile(
        path.join(root, file),
        await readFile(path.join(workspaceRoot, file)),
      );
    await saveInputs(paths.inputsDir, id, {
      competitors: [
        { advertorialUrl: null, salesPageUrl: "https://example.com/product" },
      ],
      locale: "nl-NL",
      currency: "EUR",
      createBrand: false,
      productImage: null,
    });
    const inputs = JSON.parse(
      await readFile(path.join(paths.inputsDir, id + ".json"), "utf8"),
    ).inputs;
    const downloadHash = createHash("sha256")
      .update(JSON.stringify({ competitors: inputs.competitors, locale: inputs.locale }))
      .digest("hex");
    await writeFile(
      path.join(paths.stateDir, id + ".json"),
      JSON.stringify({
        productId: id,
        status: "approved",
        projectPath: project,
        assets: [],
        limitations: [],
        summary: "Approved",
        downloadHash,
        updatedAt: new Date().toISOString(),
      }),
    );
    await savePageCapture(project, 1, "content", {
      ...capture(),
      url: "https://example.com/product",
      requestedUrl: "https://example.com/product",
    });
    const context = await buildTranslationContext(id, paths);
    assert.equal(context.pages.length, 6);
    assert.equal(context.pages[1].page, "content");
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

test("Website translation sends only unique texts, caches valid blocks across retries, previews locally and waits for approval", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "site-translation-")),
    id = "a".repeat(24);
  const paths = {
    root,
    inputsDir: path.join(root, "inputs"),
    stateDir: path.join(root, "workflows"),
    projectsDir: path.join(root, "projects"),
  };
  const project = path.join(paths.projectsDir, "fixture-nl-nl");
  await cp(path.join(workspaceRoot,"funnelish-library"),path.join(root,"funnelish-library"),{recursive:true});
  try {
    await mkdir(project, { recursive: true });
    await mkdir(paths.stateDir, { recursive: true });
    for (const dir of ["agents/prompts", "agents/references"])
      await mkdir(path.join(root, dir), { recursive: true });
    for (const file of [
      "agents/prompts/03-translation-execution.md",
      "agents/references/translation-prompt.md",
    ])
      await writeFile(
        path.join(root, file),
        await readFile(path.join(workspaceRoot, file)),
      );
    await saveInputs(paths.inputsDir, id, {
      competitors: [
        {
          advertorialUrl: "https://example.com/article",
          salesPageUrl: "https://example.com/product",
        },
      ],
      locale: "nl-NL",
      currency: "EUR",
      createBrand: false,
      productImage: null,
    });
    const inputs = JSON.parse(
      await readFile(path.join(paths.inputsDir, id + ".json"), "utf8"),
    ).inputs;
    const downloadHash = createHash("sha256")
      .update(
        JSON.stringify({
          competitors: inputs.competitors,
          locale: inputs.locale,
        }),
      )
      .digest("hex");
    await writeFile(
      path.join(paths.stateDir, id + ".json"),
      JSON.stringify({
        productId: id,
        status: "approved",
        projectPath: project,
        assets: [],
        limitations: [],
        summary: "Approved",
        downloadHash,
        updatedAt: new Date().toISOString(),
      }),
    );
    const page = capture();
    await savePageCapture(project, 1, "advertorial", page);
    await savePageCapture(project, 1, "content", {
      ...page,
      url: "https://example.com/product",
    });
    await assert.rejects(() => approveTranslation(id, paths), /Revê/);
    let calls = 0,
      sent: string[][] = [];
    const fake = async (
      prompt: string,
      _cwd: string,
      _schema: string,
      writable: boolean,
    ) => {
      assert.equal(writable, false);
      if (prompt.includes("structural planner for a website reconstruction")) {
        const input = JSON.parse(prompt.split("Captured data:\n")[1]) as { page: "advertorial"|"content"; order: string[] }[];
        return { result: { version: 1, pages: Object.fromEntries(input.map(item => [item.page, { sections: [item.order] }])) }, usage: null };
      }
      calls++;
      assert.ok(prompt.includes("14. Use local quotation marks"));
      assert.ok(prompt.includes("Target country: Netherlands"));
      assert.ok(prompt.includes("Amsterdam, Rotterdam, Utrecht, Den Haag"));
      assert.ok(prompt.includes("replace the competitor's product or brand name"));
      assert.ok(prompt.includes("a commercial Birmingham reference must not remain"));
      assert.ok(prompt.includes("Never leave a foreign currency symbol"));
      assert.ok(prompt.includes("approved store guarantee is always 90 days"));
      assert.ok(prompt.includes("never change treatment duration"));
      assert.ok(!prompt.includes("font-size:24px"));
      assert.ok(!prompt.includes("<body>"));
      const blocks = JSON.parse(prompt.split("Blocks: ")[1]);
      sent.push(blocks.map((b: any) => b.source));
      assert.equal(
        blocks.filter((b: any) => b.source === "Do not tone this down.").length,
        calls === 1 ? 1 : 0,
      );
      return {
        result: {
          translations: blocks.map((b: any, i: number) => ({
            id: b.id,
            text:
              calls === 1 && i === 0
                ? "<script>bad</script>"
                : b.source.replace("Stay", "Blijf").replace("bold", "krachtig"),
          })),
          issues:
            calls === 2
              ? [
                  {
                    id: "t0",
                    message: "O valor monetário será revisto manualmente.",
                    blocking: true,
                  },
                ]
              : [],
        },
        usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5 },
      };
    };
    await startTranslation(id, paths, fake);
    const failed = await wait(id, paths, (s) => s?.status === "failed");
    assert.ok(failed.translatedBlocks > 0);
    await startTranslation(id, paths, fake);
    let state = await wait(
      id,
      paths,
      (s) => s?.status === "awaiting_review" || s?.status === "failed",
    );
    assert.equal(state.status, "awaiting_review", state.message);
    assert.equal(calls, 2);
    assert.equal(sent[1].length, 1, "Retry must send only the invalid block");
    assert.ok(
      !state.notes.includes("O valor monetário será revisto manualmente."),
      "A valid direct translation must not be blocked by advisory issues",
    );
    assert.equal(state.pages.length, 6);
    assert.equal(state.approvedAt, null);
    assert.ok(state.cachedBlocks > 0);
    const html = await readFile(
      path.join(project, state.pages[0].output),
      "utf8",
    );
    assert.ok(html.includes("Blijf"));
    assert.ok(!html.includes("<script"));
    const original = JSON.parse(
      await readFile(
        path.join(project, "funil/copy/competitor-1/advertorial/page.json"),
        "utf8",
      ),
    );
    assert.equal(original.blocks[0].source, "Stay <strong>bold</strong>!");
    assert.equal((await workflowView(id, paths))?.stages.length, 6);
    assert.equal(
      (await workflowView(id, paths))?.stages[3].status,
      "pending_validation",
    );
    await startTranslation(id, paths, fake);
    assert.equal(
      calls,
      2,
      "Opening an existing preview must not start more AI",
    );
    await wait(id,paths,s=>s?.status==="awaiting_review");
    state = await approveTranslation(id, paths);
    assert.equal(state.status, "completed");
    assert.ok(state.approvedAt);
    assert.equal(
      (await workflowView(id, paths))?.status,
      "ready",
    );
    await writeFile(
      path.join(project, state.pages[0].output),
      html.replace("Blijf", "Blijf altijd"),
    );
    assert.equal((await translationInfo(id, paths)).previewsChanged, true);
    assert.equal(
      (await workflowView(id, paths))?.stages[3].status,
      "pending_validation",
    );
    await assert.rejects(() => approveTranslation(id, paths), /atualizada/);
    assert.equal((await translationInfo(id, paths)).previewsChanged, true);
    assert.equal(calls, 2);
    await savePageCapture(project, 1, "advertorial", {
      ...page,
      title: "changed source",
    });
    assert.equal((await translationInfo(id, paths)).stale, true);
    await assert.rejects(() => approveTranslation(id, paths), /atualizada/);
  } finally {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
  }
});

test("Translation waits for Brand & Media and ignores later media-only changes", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "translation-independent-"));
  const id = "b".repeat(24);
  const paths = {
    root,
    inputsDir: path.join(root, "inputs"),
    stateDir: path.join(root, "workflows"),
    projectsDir: path.join(root, "projects"),
  };
  const project = path.join(paths.projectsDir, "heater-nl-nl");
  await cp(path.join(workspaceRoot,"funnelish-library"),path.join(root,"funnelish-library"),{recursive:true});
  try {
    await mkdir(project, { recursive: true });
    await mkdir(paths.stateDir, { recursive: true });
    for (const file of [
      "agents/prompts/03-translation-execution.md",
      "agents/references/translation-prompt.md",
    ]) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(
        path.join(root, file),
        await readFile(path.join(workspaceRoot, file)),
      );
    }
    await saveInputs(paths.inputsDir, id, {
      competitors: [{
        advertorialUrl: "https://example.com/article",
        salesPageUrl: "https://example.com/product",
      }],
      locale: "nl-NL",
      currency: "EUR",
      createBrand: true,
      sameProduct: true,
      productImage: null,
    });
    const saved = JSON.parse(
      await readFile(path.join(paths.inputsDir, id + ".json"), "utf8"),
    ).inputs;
    const downloadHash = createHash("sha256")
      .update(JSON.stringify({ competitors: saved.competitors, locale: saved.locale }))
      .digest("hex");
    await writeFile(
      path.join(paths.stateDir, id + ".json"),
      JSON.stringify({
        productId: id,
        status: "approved",
        projectPath: project,
        assets: [],
        limitations: [],
        summary: "Approved",
        downloadHash,
        updatedAt: new Date().toISOString(),
      }),
    );
    await mkdir(path.join(root, "branding"), { recursive: true });
    const brandFile = path.join(root, "branding", id + ".json");
    await writeFile(
      brandFile,
      JSON.stringify({
        productId: id,
        status: "failed",
        brandName: "Warmio",
        selection: [{ path: "content/generator/pending.webp", status: "pending" }],
        message: "Image generation failed",
        updatedAt: new Date().toISOString(),
      }),
    );
    const page = capture();
    await savePageCapture(project, 1, "advertorial", page);
    await savePageCapture(project, 1, "content", {
      ...page,
      url: "https://example.com/product",
    });

    await assert.rejects(
      () => buildTranslationContext(id, paths),
      /Conclui Brand & Media/,
    );

    const brand = JSON.parse(await readFile(brandFile, "utf8"));
    brand.status = "completed";
    brand.selection.push({ path: "content/generator/another.webp", status: "completed" });
    await writeFile(brandFile, JSON.stringify(brand));
    const first = await buildTranslationContext(id, paths);
    assert.equal(first.brandingReady, true);
    assert.equal(first.pages.length, 6);

    brand.selection.push({ path: "content/generator/third.webp", status: "completed" });
    await writeFile(brandFile, JSON.stringify(brand));
    const second = await buildTranslationContext(id, paths);
    assert.equal(second.fingerprint, first.fingerprint);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});
