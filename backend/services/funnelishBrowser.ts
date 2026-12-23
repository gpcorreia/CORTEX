import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { spawn, type ChildProcess } from "node:child_process";
import { access, readdir } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { workspaceRoot } from "../config.js";

/** Funnelish is driven through its own UI in a dedicated Chrome profile.
 *  Chrome is started as a normal browser (no automation flags) and Playwright
 *  attaches over CDP: Google/Funnelish sign-in refuses browsers launched by
 *  Playwright ("this browser may not be secure"). The user logs in once by
 *  hand; no password is read or stored by us. The profile lives in data/ (gitignored). */
export const FUNNELISH_APP = "https://app.funnelish.com";
export const funnelishProfileDir = (root = workspaceRoot) => path.join(root, "data/funnelish-profile");

async function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    path.join(process.env.PROGRAMFILES || "C:/Program Files", "Google/Chrome/Application/chrome.exe"),
    path.join(process.env["PROGRAMFILES(X86)"] || "C:/Program Files (x86)", "Google/Chrome/Application/chrome.exe"),
    path.join(process.env.LOCALAPPDATA || "", "Google/Chrome/Application/chrome.exe"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
  ].filter(Boolean) as string[];
  for (const file of candidates) if (await access(file).then(() => true, () => false)) return file;
  throw Error("Google Chrome não encontrado (definir CHROME_PATH).");
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = net.createServer().once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as net.AddressInfo).port;
      server.close(() => resolve(port));
    });
  });

export interface FunnelishSession { browser: Browser; context: BrowserContext; page: Page; chrome: ChildProcess }

/** Headless Chrome announces itself as "HeadlessChrome" in its user agent; we
 *  send the normal one (same version, read from the install folder) so the
 *  Funnelish app sees the same browser as when the window is visible. */
async function normalUserAgent(file: string) {
  const version = (await readdir(path.dirname(file)).catch(() => [] as string[])).find((n) => /^\d+\.\d+\.\d+\.\d+$/.test(n));
  return version
    ? `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`
    : null;
}

/** Runs in the background (no window) unless `visible`: only the login, where
 *  the user types the password, needs a window. */
export async function openFunnelish(options: { root?: string; url?: string; visible?: boolean } = {}): Promise<FunnelishSession> {
  const port = await freePort();
  const file = await chromePath();
  const agent = options.visible ? null : await normalUserAgent(file);
  const chrome = spawn(file, [
    ...(options.visible ? [] : ["--headless=new", ...(agent ? [`--user-agent=${agent}`] : [])]),
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${funnelishProfileDir(options.root)}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1440,900",
    options.url ?? FUNNELISH_APP + "/funnels",
  ], { stdio: "ignore" });
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) break;
    } catch {}
    if (chrome.exitCode !== null) throw Error("O Chrome fechou ao arrancar (o perfil já está aberto noutra janela?).");
    if (Date.now() > deadline) { chrome.kill(); throw Error("O Chrome não respondeu."); }
    await new Promise((r) => setTimeout(r, 300));
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? (await context.newPage());
  // CDP is available before Chrome finishes its initial navigation. Never
  // interpret an empty/loading tab as an authenticated Funnelish session.
  try { await page.goto(options.url ?? FUNNELISH_APP + '/funnels', {waitUntil:'domcontentloaded',timeout:60000}); }
  catch(error){await browser.close().catch(()=>undefined);chrome.kill();throw error;}
  return { browser, context, page, chrome };
}

export class FunnelishLoginRequiredError extends Error {
  readonly code='FUNNELISH_LOGIN_REQUIRED';
  constructor(){super("A sessão do Funnelish expirou. Usa 'Ligar ao Funnelish' para iniciar sessão.");}
}

/** Require positive app evidence after the SPA has resolved authentication. */
export async function isLoggedIn(page: Page) {
  const ready='a.funnel-row__link, [class*="funnel-sidenav"] a, a[href="/funnels"]';
  if(page.url()==='about:blank')return false;
  if(new URL(page.url()).origin!==FUNNELISH_APP)return false;
  await page.waitForFunction(({origin,ready})=>location.origin===origin&&Boolean(document.querySelector('input[type="password"]')||document.querySelector(ready)),{origin:FUNNELISH_APP,ready},{timeout:20000}).catch(()=>undefined);
  const url=new URL(page.url());
  if(url.origin!==FUNNELISH_APP||!/^\/funnels(?:\/|$)/.test(url.pathname))return false;
  if(await page.locator('input[type="password"]').isVisible().catch(()=>false))return false;
  return page.locator(ready).evaluateAll(elements=>elements.some(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;})).catch(()=>false);
}

/** Close the Chrome window we started (only ours: the dedicated profile). */
export async function closeFunnelish(session: FunnelishSession) {
  await session.browser.close().catch(() => undefined);
  if (session.chrome.exitCode === null) session.chrome.kill();
}
