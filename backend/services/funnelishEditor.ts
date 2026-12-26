import type { Page } from "playwright";
import { FUNNELISH_APP, FunnelishLoginRequiredError } from "./funnelishBrowser.js";
import { dismissFunnelishWelcome } from "./funnelishFunnel.js";

type EditorRef = { funnelId: number | string; stepId: number | string; pageId: number | string };
// Persist the app entry point, never the editor's temporary session identifier.
export const stepEditorUrl = (f: number | string, s: number | string, _p?: number | string) =>
  `${FUNNELISH_APP}/funnels/${f}/steps/${s}`;

/** Use the app's popup/handshake, rather than a sessionless editor URL.
 * Callers install config interception on the context before opening the popup.
 * Keep the launcher alive until the returned editor has finished its work. */
export async function openPageEditor(page: Page, ref: EditorRef) {
  await page.goto(stepEditorUrl(ref.funnelId, ref.stepId), { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="step-header-edit"], input[type="password"]')), undefined, { timeout: 30_000 });
  if (await page.locator('input[type="password"]').isVisible().catch(() => false)) throw new FunnelishLoginRequiredError();
  await dismissFunnelishWelcome(page);
  const rows = page.locator('.variant-row');
  await rows.first().waitFor();
  const variant = rows.filter({ has: page.locator(`img[src*="preview%3D${ref.pageId}%26"], img[src*="preview=${ref.pageId}&"]`) });
  // The list opens on "Active": a variant at 0% (the Shopify one) is only under "All" (Towella, 2026-12-25).
  // Without this the step's own "Edit page", which belongs to another variant, was pressed.
  if (await variant.count() === 0) {
    const all = page.getByText(/^\s*All\s*·\s*\d+\s*$/).first();
    const total = Number((await all.textContent({ timeout: 5_000 }).catch(() => ""))?.match(/\d+/)?.[0] ?? 0);
    if (total > await rows.count()) {
      await all.click();
      await variant.first().waitFor({ timeout: 15_000 }).catch(() => undefined);
    }
  }
  let button = page.getByRole('button', { name: 'Edit page', exact: true });
  if (await variant.count() === 1) {
    await variant.locator('.variant-row__title').click();
    button = page.getByRole('dialog').getByRole('button', { name: 'Edit page', exact: true });
  }
  else if (await rows.count() !== 1) throw Error(`Não foi possível identificar com segurança a variante ${ref.pageId} para abrir o editor.`);
  // Some app actions open with noopener: those tabs emit context.page, not popup.
  const [editor] = await Promise.all([page.context().waitForEvent('page', { timeout: 30_000 }), button.click()]);
  try {
  await editor.waitForURL(u => u.origin === 'https://editor.v2.funnelish.com' && Boolean(u.searchParams.get('sessionId')), { timeout: 30_000, waitUntil: 'domcontentloaded' });
  const url = new URL(editor.url());
  if (url.origin !== 'https://editor.v2.funnelish.com' ||
      url.searchParams.get('mode') !== 'funnel_page' ||
      url.searchParams.get('funnel') !== String(ref.funnelId) ||
      url.searchParams.get('step') !== String(ref.stepId) ||
      url.searchParams.get('page') !== String(ref.pageId) || !url.searchParams.get('sessionId'))
    throw Error(`O Funnelish abriu uma sessão que não corresponde à página ${ref.pageId} (modo ${url.searchParams.get('mode')}, funil ${url.searchParams.get('funnel')}, step ${url.searchParams.get('step')}, página ${url.searchParams.get('page')}, sessão presente ${Boolean(url.searchParams.get('sessionId'))}); nada foi gravado.`);
  return editor;
  } catch (error) { await editor.close().catch(() => undefined); throw error; }
}
