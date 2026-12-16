import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "playwright";
import { FUNNELISH_APP, isLoggedIn, type FunnelishSession } from "./funnelishBrowser.js";

/** Funnel all new products start from (MENTORSHIP_TEMPLATE). */
export const TEMPLATE_FUNNEL_ID = "1300866";
export const FUNNEL_DOMAIN = "www.louvidian.com";

/** "NL - Kalmera - 17/12": market, brand and the day the funnel runs (the next day). */
export function funnelName(locale: string, brand: string, now = new Date()) {
  const market = (locale.split("-")[1] || locale).toUpperCase();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${market} - ${brand} - ${pad(day.getDate())}/${pad(day.getMonth() + 1)}`;
}

/** Path after the domain: the brand in lowercase, URL-safe. */
export const funnelPath = (brand: string) =>
  brand.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export interface FunnelRecord {
  funnelId: string;
  name: string;
  url: string;
  domain: string;
  path: string;
  templateFunnelId: string;
  duplicatedAt: string | null;
  configuredAt: string | null;
}

export async function readFunnelRecord(projectPath: string): Promise<FunnelRecord | null> {
  return readFile(path.join(projectPath, "funil", "funnelish.json"), "utf8").then(JSON.parse, () => null);
}

type Log = (step: string) => Promise<void>;

async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
}

/** Funnels in the list as {id, name}. */
async function listFunnels(page: Page) {
  await page.goto(FUNNELISH_APP + "/funnels", { waitUntil: "domcontentloaded" });
  await settle(page);
  // /funnels may reopen the last funnel: go back to the list from the side nav.
  if (!/\/funnels\/?$/.test(new URL(page.url()).pathname)) {
    await page.locator("a.funnel-sidenav__conte, [class*=funnel-sidenav] a[href='/funnels']").first().click();
    await settle(page);
  }
  await page.locator("a.funnel-row__link").first().waitFor({ timeout: 30_000 });
  return page.locator("a.funnel-row__link").evaluateAll((links) =>
    links.map((a) => ({ id: (a.getAttribute("href") || "").split("/").pop() || "", name: (a.textContent || "").trim() })));
}

/**
 * Duplicate the template funnel under `name` (unless a funnel with that exact
 * name already exists), then set domain and path in its Settings and save them.
 * Never touches delete buttons; stops at the first unexpected screen.
 */
export async function duplicateAndConfigure(
  session: FunnelishSession,
  target: { name: string; path: string; domain?: string; templateId?: string },
  log: Log,
): Promise<FunnelRecord> {
  const page = session.page;
  const templateId = target.templateId ?? TEMPLATE_FUNNEL_ID;
  const domain = target.domain ?? FUNNEL_DOMAIN;
  if (!(await isLoggedIn(page))) throw Error("Sessão Funnelish expirada: correr scripts/funnelish-login.mts.");

  let funnels = await listFunnels(page);
  await log("01-lista");
  let existing = funnels.find((f) => f.name === target.name);
  let duplicatedAt: string | null = null;
  if (!existing) {
    const row = page.locator(`div.funnel-row:has(a.funnel-row__link[href$="/funnels/${templateId}"])`).first();
    if (!(await row.count())) throw Error(`Funil modelo ${templateId} não encontrado na lista.`);
    const before = new Set(funnels.map((f) => f.id));
    // Row actions only show on hover. clone-button is Funnelish's own test id.
    await row.locator('.funnel-row__name-cell').hover();
    const duplicate = row.locator('button[data-testid="clone-button"]');
    if ((await duplicate.count()) !== 1) throw Error("Botão 'Duplicate funnel' não encontrado na linha do modelo.");
    // The row link overlays the action icons: deliver the click to the button itself.
    await duplicate.dispatchEvent("click");
    await page.waitForTimeout(800);
    await log("02-dialogo-duplicar");
    const dialog = page.locator("[role=dialog], .v-modal, [class*=modal], [class*=dialog]").filter({ has: page.locator("input") }).last();
    await dialog.waitFor({ timeout: 15_000 });
    const input = dialog.locator("input[type=text], input:not([type])").first();
    await input.fill(target.name);
    await log("03-nome-preenchido");
    const confirm = page.getByRole("button", { name: "Clone funnel", exact: true });
    if ((await confirm.count()) !== 1) throw Error("Botão 'Clone funnel' do diálogo não encontrado.");
    await confirm.click();
    duplicatedAt = new Date().toISOString();
    await settle(page);
    await page.waitForTimeout(3000);
    await log("04-depois-de-duplicar");
    // Find the new funnel by its exact name (a new id that was not there before).
    for (let attempt = 0; attempt < 5 && !existing; attempt++) {
      funnels = await listFunnels(page);
      existing = funnels.find((f) => f.name === target.name && !before.has(f.id));
      if (!existing) await page.waitForTimeout(3000);
    }
    if (!existing) throw Error("O funil duplicado não apareceu na lista com o nome " + target.name);
  }

  await page.goto(`${FUNNELISH_APP}/funnels/${existing.id}/settings`, { waitUntil: "domcontentloaded" });
  await settle(page);
  await log("05-settings-antes");
  const nameInput = page.locator("input.v-field2__input").first();
  if ((await nameInput.inputValue()) !== target.name) throw Error("As settings abertas não são do funil " + target.name);

  // Domain: pick the Louvidian domain if another one is selected.
  const domainTrigger = page.locator("button.v-menu-select__trigger").filter({ hasText: /\.[a-z]{2,}/i }).first();
  if (!((await domainTrigger.textContent()) || "").includes(domain)) {
    await domainTrigger.click();
    await page.waitForTimeout(500);
    const option = page.locator("[role=menuitem], [role=option], [role=menuitemradio]").filter({ hasText: domain });
    await (await option.count() ? option.first() : page.getByText(domain, { exact: true }).last()).click();
    await page.waitForTimeout(500);
  }
  const pathInput = page.locator("input.fset-group__input").first();
  await pathInput.fill(target.path);
  await log("06-settings-preenchidas");
  const save = page.getByRole("button", { name: "Save changes" });
  if (await save.isEnabled()) {
    await save.click();
    await settle(page);
  }
  // Saving returns to Steps: reopen Settings to read what was stored.
  await page.goto(`${FUNNELISH_APP}/funnels/${existing.id}/settings`, { waitUntil: "domcontentloaded" });
  await settle(page);
  await log("07-settings-guardadas");
  const savedPath = await page.locator("input.fset-group__input").first().inputValue();
  const savedDomain = (await page.locator("button.v-menu-select__trigger").filter({ hasText: /\.[a-z]{2,}/i }).first().textContent()) || "";
  if (savedPath !== target.path || !savedDomain.includes(domain))
    throw Error(`As settings não ficaram guardadas (domínio "${savedDomain.trim()}", path "${savedPath}").`);
  return {
    funnelId: existing.id,
    name: target.name,
    url: `https://${domain}/${target.path}`,
    domain,
    path: target.path,
    templateFunnelId: templateId,
    duplicatedAt,
    configuredAt: new Date().toISOString(),
  };
}

export async function saveFunnelRecord(projectPath: string, record: FunnelRecord) {
  await mkdir(path.join(projectPath, "funil"), { recursive: true });
  await writeFile(path.join(projectPath, "funil", "funnelish.json"), JSON.stringify(record, null, 2) + "\n");
}
