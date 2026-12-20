import { chromium } from "playwright";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  const id = "b".repeat(24);
  let saved = {
    advertorialUrl: "https://one.com/article",
    salesPageUrl: "https://one.com/product",
    createBrand: false,
    productImage: null,
    locale: "nl-NL",
    currency: "EUR",
  };
  await page.route("**/api/status", (r) =>
    r.fulfill({ json: { inputSchema: 5, mediaMode: "download-review-only" } }),
  );
  await page.route("**/api/research", (r) =>
    r.fulfill({
      json: {
        products: [
          { id, name: "Fixture", approved: true, tested: false, fields: {} },
        ],
        syncedAt: new Date().toISOString(),
      },
    }),
  );
  await page.route("**/api/inputs/*", (r) => {
    if (r.request().method() === "POST") saved = r.request().postDataJSON();
    return r.fulfill({ json: { inputs: saved } });
  });
  await page.route("**/api/workflows/**", (r) => r.fulfill({ json: {inputError:"",media:null} }));
  await page.goto(process.env.APP_URL??"http://127.0.0.1:3110");
  await page
    .getByRole("button", { name: "Preparar teste", exact: true })
    .click();
  await page.waitForFunction(() => !document.querySelector("#save").disabled);
  if ((await page.locator("[data-competitor]").count()) !== 1)
    throw Error("Legacy inputs did not load as one competitor");
  for (const n of [2, 3]) {
    await page.locator("#add-competitor").click();
    await page
      .locator(`#advertorialUrl-${n}`)
      .fill(`https://competitor${n}.com/article`);
    await page
      .locator(`#salesPageUrl-${n}`)
      .fill(`https://competitor${n}.com/product`);
  }
  if (!(await page.locator("#add-competitor").isDisabled()))
    throw Error("Maximum three not enforced");
  await page
    .getByRole("button", { name: "Remover concorrente", exact: true })
    .first()
    .click();
  if (
    (await page.locator("#salesPageUrl-2").inputValue()) !==
    "https://competitor3.com/product"
  )
    throw Error("Remove did not preserve remaining links");
  await page.locator("#add-competitor").click();
  await page.locator("#advertorialUrl-3").fill("https://four.com/article");
  await page.locator("#salesPageUrl-3").fill("https://four.com/product");
  await page
    .getByRole("button", { name: "Guardar inputs", exact: true })
    .click();
  await page.waitForFunction(() =>
    document
      .querySelector("#form-status")
      .textContent.includes("Inputs guardados"),
  );
  if (
    saved.competitors.length !== 3 ||
    saved.advertorialUrl !== undefined ||
    saved.competitors[1].salesPageUrl !== "https://competitor3.com/product"
  )
    throw Error("Saved JSON incorrect");
  await page.locator("#close").click();
  await page
    .getByRole("button", { name: "Preparar teste", exact: true })
    .click();
  await page.waitForFunction(() => !document.querySelector("#save").disabled);
  if ((await page.locator("[data-competitor]").count()) !== 3)
    throw Error("Three saved competitors did not restore");
  await page.setViewportSize({ width: 390, height: 844 });
  if (
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  )
    throw Error("Mobile overflow");
  console.log(
    "Competitor inputs: legacy restore, add to three, remove/reindex, save JSON and restore passed.",
  );
} finally {
  await browser.close();
}
