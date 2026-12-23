// Opens the dedicated Funnelish Chrome profile (normal Chrome, no automation flags)
// so the user can log in by hand. Waits up to 10 minutes, then closes.
// No credentials are read or stored by us. Usage: npx tsx scripts/funnelish-login.mts
import { openFunnelish, isLoggedIn, closeFunnelish } from "../backend/services/funnelishBrowser.js";

const session = await openFunnelish({visible:true});
console.log("À espera do login (até 10 minutos)…");
const deadline = Date.now() + 10 * 60_000;
let ok = false, url = "";
try {
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3000));
    // The login may open new tabs/popups (Google): look at every tab.
    for (const page of session.context.pages())
      if (/app\.funnelish\.com\/funnels/.test(page.url()) && (await isLoggedIn(page).catch(() => false))) { ok = true; url = page.url(); }
    if (ok || session.chrome.exitCode !== null) break;
  }
} catch (error) {
  console.log("Janela fechada antes de confirmar o login:", (error as Error).message.split("\n")[0]);
}
console.log(ok ? "Sessão Funnelish ativa: " + url : "Login não concluído.");
if (ok) await new Promise((r) => setTimeout(r, 3000)); // let the session cookies persist
await closeFunnelish(session);
process.exit(ok ? 0 : 1);
