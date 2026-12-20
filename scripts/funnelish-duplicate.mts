// Section 5 from the terminal (same code the workflow runs when the translation is approved):
// duplicate the template funnel, set domain + path, clean the step paths.
// Name "<MERCADO> - <Marca> - <DD/MM de amanhã>", path = marca em minúsculas.
// Usage: npx tsx scripts/funnelish-duplicate.mts <productId>
// If the Funnelish session expired, run scripts/funnelish-login.mts first.
import { startFunnelSetup, getFunnelSetup, funnelSetupIdle } from "../backend/services/funnelSetup.js";

const [id] = process.argv.slice(2);
if (!id) throw Error("Indica o productId.");
const started = await startFunnelSetup(id);
console.log(started?.status, started?.message);
await funnelSetupIdle();
const state = await getFunnelSetup(id);
console.log(state?.status, state?.message);
if (state?.funnel) console.log(JSON.stringify(state.funnel, null, 2));
process.exit(state?.status === "completed" ? 0 : 1);
