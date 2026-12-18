import { chromium } from "playwright";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("http://127.0.0.1:3110");
await page
  .getByRole("button", { name: "Preparar teste", exact: true })
  .first()
  .waitFor({ timeout: 30000 });
console.log(await page.locator("#count").textContent());
await page
  .getByRole("button", { name: "Preparar teste", exact: true })
  .first()
  .click();
await page.waitForFunction(() => !document.querySelector("#save").disabled);
await page.locator("#advertorial").fill("https://example.com/article");
await page.locator("#branding").uncheck();
await page.locator("#sales").fill("https://example.com/sales");
await page.locator("#locale").selectOption("en-GB");
await page.locator("#currency").selectOption("GBP");
// UI submission uses an intercepted response: never save fixture links to a real research product.
let payload;
await page.route("**/api/inputs/*", async (route) => {
  if (route.request().method() === "POST") {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: { status: "inputs_saved" } });
  } else await route.continue();
});
await page.getByRole("button", { name: "Guardar inputs", exact: true }).click();
await page
  .getByText(
    "Inputs guardados. Sessão 1 concluída; nenhuma etapa de IA foi iniciada.",
    { exact: true },
  )
  .waitFor();
if (payload.createBrand !== false || payload.productImage !== null || payload.locale !== 'en-GB' || payload.currency !== 'GBP')
  throw new Error("Optional input defaults incorrect");
await page.getByRole("button", { name: "Fechar", exact: true }).click();
await page.setViewportSize({ width: 390, height: 844 });
const overflow = await page.evaluate(
  () => document.documentElement.scrollWidth > innerWidth,
);
await page
  .getByRole("button", { name: "Preparar teste", exact: true })
  .first()
  .click();
await page.waitForFunction(() => !document.querySelector("#save").disabled);
await browser.close();
if (errors.length || overflow)
  throw new Error(JSON.stringify({ errors, overflow }));
console.log(
  "Browser: desktop/mobile, real sheet, form and mocked save passed.",
);
