import { chromium } from "playwright";
import path from "node:path";
import os from "node:os";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    }),
    id = "f".repeat(24),
    other = "e".repeat(24),
    base = process.env.APP_URL ?? "http://127.0.0.1:1000";
  let saved = null,
    phase = "draft",
    starts = 0,
    brandApprovals = 0,
    customName = null,
    nameRequests = 0,
    customCreates = 0;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const png = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 80;
      c.height = 120;
      const x = c.getContext("2d");
      x.fillStyle = "#34644e";
      x.fillRect(15, 10, 50, 100);
      return c.toDataURL().split(",")[1];
    }),
    "base64",
  );
  const view = () => ({
    id,
    productName: "Fixture product",
    status:
      phase === "draft"
        ? "ready"
        : phase === "translation_done"
          ? "awaiting_implementation"
          : phase === "done"
            ? "ready"
            : "pending_validation",
    progress: phase === "done" ? 43 : 29,
    locale: "nl-NL",
    currency: "EUR",
    createBrand: true,
    inputError: "",
    selectionCount: 3,
    projectPath: "projects/fixture-nl-nl",
    media:
      phase === "draft"
        ? null
        : {
            status: phase === "review" ? "awaiting_review" : "approved",
            summary: "Download complete. Organize generator selection.",
            count: 10,
            limitations: [],
          },
    brand:
      phase === "custom"
        ? {
            status: "awaiting_brand_creation",
            revision: 0,
            brandName: customName,
            nameSource: "user",
            nameOptions: [],
            bundles: [],
            notes: [],
          }
        : phase === "names"
          ? {
              status: "awaiting_name_choice",
              revision: 0,
              notes: [],
              bundles: [],
              nameOptions: [
                {
                  id: "1",
                  name: "Joy Herb",
                  kind: "product_adaptation",
                  reason: "Adaptação do produto",
                },
                {
                  id: "2",
                  name: "Luvia",
                  kind: "creative_related",
                  reason: "Relacionado",
                },
                {
                  id: "3",
                  name: "Vivia",
                  kind: "creative_related",
                  reason: "Relacionado",
                },
              ],
            }
          : phase === "failed"
            ? {
                status: "failed",
                revision: 1,
                brandName: "Testora",
                draftAvailable: true,
                logo: "",
                master: "",
                bundles: [],
                notes: ["Master quality issue"],
              }
            : phase === "brand"
              ? {
                  status: "awaiting_approval",
                  revision: 1,
                  brandName: customName || "Testora",
                  logo: "brand/logo.svg",
                  master: "brand/product-master.webp",
                  bundleQuantities: [1, 3],
                  bundles: [],
                  notes: [],
                  usage: { inputTokens: 100, outputTokens: 20 },
                }
              : ["done", "translation_review", "translation_done"].includes(
                    phase,
                  )
                ? {
                    status: "completed",
                    revision: 1,
                    brandName: "Testora",
                    logo: "brand/logo.svg",
                    master: "brand/product-master.webp",
                    bundles: [],
                    notes: [],
                    usage: { inputTokens: 150, outputTokens: 30 },
                  }
                : null,
    stages: [
      { id: 1, name: "Parameters", status: "completed" },
      {
        id: 2,
        name: "Download",
        status: phase === "review" ? "pending_validation" : "completed",
        description: "Media",
      },
      {
        id: 3,
        name: "Brand & Media",
        status:
          phase === "brand"
            ? "pending_validation"
            : ["done", "translation_review", "translation_done"].includes(phase)
              ? "completed"
              : "blocked",
        description: "Brand approval before adaptations",
      },
      {
        id: 4,
        name: "Text Translation",
        status:
          phase === "translation_done"
            ? "completed"
            : phase === "translation_review"
              ? "pending_validation"
              : "ready",
      },
    ],
    translation: {
      capturedPages: 2,
      textBlocks: 20,
      characters: 1800,
      inputError: "",
      stale: false,
      state: ["translation_review", "translation_done"].includes(phase)
        ? {
            status:
              phase === "translation_done" ? "completed" : "awaiting_review",
            message: "Review translated pages",
            translatedBlocks: 12,
            uniqueBlocks: 12,
            cachedBlocks: 8,
            notes: [],
            pages: [
              { competitor: 1, page: "advertorial" },
              { competitor: 1, page: "content" },
            ],
          }
        : null,
    },
  });
  await page.route("**/api/status", (r) =>
    r.fulfill({ json: { inputSchema: 5 } }),
  );
  await page.route("**/api/research", (r) =>
    r.fulfill({
      json: {
        products: [
          {
            id,
            name: "Fixture product",
            approved: true,
            tested: false,
            fields: {},
          },
        ],
        syncedAt: new Date().toISOString(),
      },
    }),
  );
  await page.route("**/api/inputs/*", (r) => {
    if (r.request().method() === "POST") saved = r.request().postDataJSON();
    return r.fulfill({ json: saved ? { inputs: saved } : null });
  });
  await page.route("**/api/workflows", (r) =>
    r.fulfill({
      json: {
        workflows: [
          {
            id,
            productName: "Fixture product",
            status: "pending_validation",
            progress: 29,
            locale: "nl-NL",
            currentStep: "Branding",
          },
          {
            id: other,
            productName: "Parallel download",
            status: "running",
            progress: 14,
            locale: "en-GB",
            currentStep: "Download",
          },
        ],
      },
    }),
  );
  await page.route("**/api/workflows/**", async (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.includes("/artifacts/")) {
      await r.fulfill({ contentType: "image/png", body: png });
      return;
    }
    if (url.pathname.includes("/translation/preview/")) {
      await r.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html lang="nl"><h1>Vertaalde pagina</h1><p>Lokale preview.</p></html>',
      });
      return;
    }
    if (url.pathname.endsWith("/translation/start"))
      phase = "translation_review";
    else if (url.pathname.endsWith("/translation/approve"))
      phase = "translation_done";
    else if (url.pathname.endsWith("/start")) {
      starts++;
      phase = "review";
    }
    if (
      url.pathname.endsWith("/validate-media") ||
      url.pathname.endsWith("/branding/custom-name")
    ) {
      const body = r.request().postDataJSON();
      if (body.brandName) {
        customName = body.brandName.trim().replace(/™+$/, " ").trim();
        phase = "custom";
      } else {
        nameRequests++;
        phase = "names";
      }
    }
    if (url.pathname.endsWith("/branding/create")) {
      customCreates++;
      phase = "brand";
    }
    if (url.pathname.endsWith("/branding/choose-name")) {
      if (r.request().postDataJSON().optionId !== "1")
        throw Error("Wrong brand choice");
      phase = "failed";
    }
    if (url.pathname.endsWith("/branding/review-draft")) phase = "brand";
    if (url.pathname.endsWith("/branding/approve")) {
      brandApprovals++;
      const body = r.request().postDataJSON();
      if (body.quantities.join(",") !== "1,3")
        throw Error("Offer quantities missing");
      phase = "done";
    }
    await r.fulfill({ json: view() });
  });
  await page.goto(base);
  await page
    .getByRole("button", { name: "Preparar teste", exact: true })
    .click();
  await page.waitForFunction(() => !document.querySelector("#save").disabled);
  await page.locator("#advertorial").fill("https://example.com/article");
  await page.locator("#sales").fill("https://example.com/sales");
  await page.locator("#currency").selectOption("EUR");
  await page.locator("#branding").check();
  await page.locator("#save").click();
  if (saved) throw Error("Branding saved without required product photo");
  await page.locator("#same-product").check();
  await page.locator("#save").click();
  await page.getByRole("button", { name: "Start workflow", exact: true }).waitFor();
  if (!saved?.sameProduct || saved.productImage !== null)
    throw Error("Same-product branding must save without uploading a photo");
  if (await page.locator("#image").evaluate((input) => input.required))
    throw Error("Same-product mode still requires a photo");
  await page.locator("#same-product").uncheck();
  if (!(await page.locator("#image").evaluate((input) => input.required)))
    throw Error("Different-product mode must restore the photo requirement");
  await page
    .locator("#image")
    .setInputFiles({ name: "product.png", mimeType: "image/png", buffer: png });
  await page.locator("#save").click();
  await page
    .getByRole("button", { name: "Start workflow", exact: true })
    .waitFor();
  if (starts) throw Error("Saving started workflow automatically");
  await page
    .getByRole("button", { name: "Start workflow", exact: true })
    .click();
  await page.waitForURL("**/workflows/" + id);
  await page
    .getByRole("button", {
      name: "Validar seleção e ver marcas",
      exact: true,
    })
    .click();
  await page
    .getByRole("heading", { name: "Escolhe a marca", exact: true })
    .waitFor();
  if (await page.getByAltText("Produto master", { exact: true }).count())
    throw Error("Master shown before name choice");
  if (
    (await page
      .getByRole("button", { name: "Escolher esta marca", exact: true })
      .count()) !== 3
  )
    throw Error("Expected three brand options");
  await page.setViewportSize({ width: 390, height: 844 });
  if (
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  )
    throw Error("Brand options mobile overflow");
  await page
    .getByRole("button", { name: "Escolher esta marca", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", {
      name: "Rever logo e produto guardados",
      exact: true,
    })
    .click();
  await page.getByAltText("Produto master", { exact: true }).waitFor();
  if (brandApprovals) throw Error("Brand approval skipped");
  await page.screenshot({
    path: path.join(os.tmpdir(), "ecomm-workflow-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  if (
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  )
    throw Error("Detail mobile overflow");
  await page.locator("#quantities").fill("1, 3");
  await page
    .getByRole("button", {
      name: "Aprovar marca e adaptar seleção",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Iniciar tradução dos textos", exact: true })
    .click();
  await page.getByText("Concorrente 1 · Advertorial", { exact: true }).click();
  await page
    .getByRole("button", { name: "Mobile", exact: true })
    .first()
    .click();
  if (
    (await page
      .locator("#preview-1-advertorial")
      .evaluate((n) => n.style.width)) !== "390px"
  )
    throw Error("Mobile preview size incorrect");
  await page
    .getByRole("button", {
      name: "Aprovar tradução e versão local",
      exact: true,
    })
    .click();
  await page
    .locator("#content")
    .getByText("Etapas futuras", { exact: true })
    .waitFor();
  if (brandApprovals !== 1) throw Error("Adaptation did not wait for approval");
  await page.goto(base + "/workflows");
  await page.getByRole("link", { name: /Parallel download/ }).waitFor();
  await page.locator("#filter").selectOption("running");
  if ((await page.locator(".wf-list-row").count()) !== 1)
    throw Error("Monitor filter failed");
  if (
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  )
    throw Error("Monitor mobile overflow");
  phase = "review";
  const priorNameRequests = nameRequests;
  await page.goto(base + "/workflows/" + id);
  await page.locator("#custom-brand-name").fill("Artroviva™");
  await page
    .getByRole("button", { name: "Guardar nome (sem IA)", exact: true })
    .click();
  await page.getByText("Nome escolhido: Artroviva™", { exact: true }).waitFor();
  if (nameRequests !== priorNameRequests || customCreates !== 0)
    throw Error(
      "Saving a custom name must not call name suggestions or creation",
    );
  await page
    .getByRole("button", {
      name: "Criar logo e produto com este nome",
      exact: true,
    })
    .click();
  await page
    .getByRole("heading", { name: "Artroviva™", exact: true })
    .waitFor();
  if (customCreates !== 1 || nameRequests !== priorNameRequests)
    throw Error("Custom creation must skip naming suggestions");
  if (errors.length) throw Error(errors.join("\n"));
  console.log(
    "Modal save/start separation, photo requirement, workflow page, brand approval gate, parallel monitor and mobile passed. AI simulated.",
  );
  console.log(path.join(os.tmpdir(), "ecomm-workflow-desktop.png"));
} finally {
  await browser.close();
}
