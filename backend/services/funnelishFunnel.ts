import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "playwright";
import { FUNNELISH_APP, isLoggedIn, FunnelishLoginRequiredError, type FunnelishSession } from "./funnelishBrowser.js";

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
  steps?: StepRecord[];
  stepsCleanedAt?: string;
}

export async function readFunnelRecord(projectPath: string): Promise<FunnelRecord | null> {
  return readFile(path.join(projectPath, "funil", "funnelish.json"), "utf8").then(JSON.parse, () => null);
}

type Log = (step: string) => Promise<void>;

async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
}

/** Close only the known release-tour overlay, never a clone/save dialog. */
export async function dismissFunnelishWelcome(page: Page) {
  const popup=page.locator('.welcome-popup').filter({has:page.getByText('Funnelish V3 is here',{exact:true})});
  // The tour mounts after the authenticated navigation has already appeared.
  await popup.waitFor({state:'visible',timeout:3000}).catch(()=>undefined);
  if(!(await popup.isVisible()))return;
  await popup.getByRole('button',{name:'Close',exact:true}).click();
  await popup.waitFor({state:'hidden',timeout:10000});
}

/** Funnels in the list as {id, name}. */
async function listFunnels(page: Page) {
  await page.goto(FUNNELISH_APP + "/funnels", { waitUntil: "domcontentloaded" });
  await settle(page);
  if(!(await isLoggedIn(page)))throw new FunnelishLoginRequiredError();
  await dismissFunnelishWelcome(page);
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
  if (!(await isLoggedIn(page))) throw new FunnelishLoginRequiredError();

  let funnels = await listFunnels(page);
  await log("01-lista");
  let existing = funnels.find((f) => f.name === target.name);
  let duplicatedAt: string | null = null;
  if (!existing) {
    const row = page.locator(`div.funnel-row:has(a.funnel-row__link[href$="/funnels/${templateId}"])`).first();
    if (!(await row.count())) throw Error(`Funil modelo ${templateId} não encontrado na lista.`);
    const before = new Set(funnels.map((f) => f.id));
    // Row actions only show on hover. clone-button is Funnelish's own test id.
    await dismissFunnelishWelcome(page);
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

/** Step path without the numeric suffixes each duplication appends
 *  ("thank-you-page1-1782411752924892-1797381439548816" → "thank-you-page1"). */
export const cleanStepPath = (slug: string) => slug.replace(/-\d{10,}/g, "");

export interface StepRecord { id: string; name: string; path: string }

/** Remove duplication suffixes from every step path of the funnel (step settings → Step path). */
export async function cleanStepPaths(session: FunnelishSession, funnelId: string, log: Log): Promise<StepRecord[]> {
  const page = session.page;
  await page.goto(`${FUNNELISH_APP}/funnels/${funnelId}/steps`, { waitUntil: "domcontentloaded" });
  await settle(page);
  const steps = await page.locator("a.step-item__link").evaluateAll((links) =>
    links.map((a) => ({ id: (a.getAttribute("href") || "").split("/").pop() || "", name: (a.textContent || "").trim() })));
  if (!steps.length) throw Error("O funil não tem passos.");
  const result: StepRecord[] = [];
  for (const [index, step] of steps.entries()) {
    await page.goto(`${FUNNELISH_APP}/funnels/${funnelId}/steps/${step.id}`, { waitUntil: "domcontentloaded" });
    await settle(page);
    const slug = () => page.locator(".step-header__url").first().innerText().then((t) => t.trim().split("/").pop() || "");
    const current = await slug();
    const clean = cleanStepPath(current);
    if (clean !== current) {
      await page.locator(".step-header__side button.v-icon-button").first().click();
      const sheet = page.locator(".v-sheet").filter({ has: page.locator('[data-testid="step-settings-save"]') }).last();
      await sheet.waitFor({ timeout: 15_000 });
      const input = sheet.locator("input").filter({ hasNot: page.locator("xpath=self::*[@type='checkbox']") });
      let pathInput = null;
      for (const candidate of await input.all()) if ((await candidate.inputValue()) === current) pathInput = candidate;
      if (!pathInput) throw Error(`Campo 'Step path' não encontrado em ${step.name}.`);
      await pathInput.fill(clean);
      await log(`08-passo-${index + 1}-path`);
      await sheet.locator('[data-testid="step-settings-save"]').click();
      await settle(page);
      await page.goto(`${FUNNELISH_APP}/funnels/${funnelId}/steps/${step.id}`, { waitUntil: "domcontentloaded" });
      await settle(page);
      const saved = await slug();
      if (saved !== clean) throw Error(`O path de ${step.name} ficou "${saved}" em vez de "${clean}".`);
    }
    result.push({ id: step.id, name: step.name, path: clean });
  }
  await log("09-passos-limpos");
  return result;
}
