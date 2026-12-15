import { createApp } from "../backend/app.js";
import { env } from "../backend/configs/env.js";
import { chromium } from "playwright";
import jwt from "jsonwebtoken";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const root = path.resolve("tmp/workflow-monitor-review");
await mkdir(root, { recursive: true });
const suppliedBase=process.argv[2];
if(suppliedBase&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(suppliedBase))throw Error('Use apenas um servidor local.');
const server = suppliedBase?undefined:createApp().listen(0, "127.0.0.1");
if(server)await new Promise<void>((r) => server.once("listening", r));
const base = suppliedBase??("http://127.0.0.1:" + (server!.address() as any).port);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const token = jwt.sign(
    { email: env.adminEmail, role: "admin" },
    env.jwtSecret,
    {
      algorithm: "HS256",
      subject: "local-workflow-visual-verification",
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      expiresIn: "10m",
    },
  );
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  await context.addCookies([
    { name: env.adminCookieName, value: token, url: base },
  ]);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Previous backend with current static files; this is not an original-design screenshot.
  try {
    await context.addCookies([
      { name: env.adminCookieName, value: token, url: "http://127.0.0.1:1000" },
    ]);
    await page.goto("http://127.0.0.1:1000/workflows");
    await page.waitForTimeout(1500);
    await page.screenshot({
      path: path.join(root, "previous-server-desktop.png"),
      fullPage: true,
    });
  } catch {}
  await page.goto(base + "/workflows");
  await page.locator(".wf-product-card").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const data = await (await page.request.get(base + "/api/workflows")).json();
  const active = data.workflows.filter((w: any) => w.active !== false),
    archived = data.workflows.filter((w: any) => w.active === false);
  assert(active.some((w: any) => w.productName === "Irritation Cream"));
  assert(active.some((w: any) => w.productName === "Safe Scissor"));
  assert(active.some((w: any) => w.productName.includes("Veloma")));
  assert(active.some((w: any) => w.productName.includes("Erecton")));
  assert(active.some((w: any) => w.productName.includes("Bladder")));
  await page.screenshot({
    path: path.join(root, "after-desktop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: /Concluídos/ }).click();
  assert((await page.locator(".wf-product-card").count()) > 0);
  await page.screenshot({
    path: path.join(root, "archived-desktop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: /Ativos/ }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400); // Let the responsive sidebar transition leave the viewport.
  assert.equal(
    await page.evaluate(() =>
      Math.max(0, document.documentElement.scrollWidth - innerWidth),
    ),
    0,
  );
  await page.screenshot({
    path: path.join(root, "after-mobile.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: /Sincronizar aprovados/ }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "Pipeline atualizada" })
    .waitFor();
  for (const name of ["Irritation Cream", "Safe Scissor"]) {
    const product = active.find((w: any) => w.productName === name);
    await page.goto(base + "/workflows/" + product.id);
    await page.locator("#parameter-panel:not([hidden])").waitFor();
    await page.waitForFunction(
      () => !(document.querySelector("#save") as HTMLButtonElement)?.disabled,
    );
    assert(
      (await page.locator("#product-title").textContent())?.includes(name),
    );
  }
  // An archived workflow cannot start paid or download operations.
  const blocked = await page.request.post(
    base + "/api/workflows/" + archived[0].id + "/translation/start",
    { data: {}, headers: { Origin: base } },
  );
  assert.equal(blocked.status(), 409);
  assert.match((await blocked.json()).error, /desativado/);
  assert.deepEqual(errors, []);
  const result = {
    active: active.map((w: any) => ({ id: w.id, name: w.productName })),
    archived: archived.length,
    errors,
    sourceSyncedAt: data.syncedAt,
    newProductForms: 2,
    archivedMutationBlocked: true,
    mobileOverflow: 0,
  };
  await writeFile(
    path.join(root, "verification.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
  if(server)await new Promise<void>((r) => server.close(() => r()));
}
