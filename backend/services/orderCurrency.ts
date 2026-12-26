import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { workspaceRoot } from "../config.js";
import { atomicWrite } from "./atomicWrite.js";

interface Rate { date: string; base: string; quote: string; rate: number }
const day = /^\d{4}-\d{2}-\d{2}$/;
function valid(value: Rate, currency: string, date: string) {
  const age = Date.parse(date) - Date.parse(value.date);
  return value.base === currency && value.quote === "EUR" && day.test(value.date)
    && age >= 0 && age <= 10 * 86400000 && Number.isFinite(value.rate) && value.rate > 0;
}
/** Reference-rate conversion for EUR reports. Preserve amount, source and observation date in notes. */
export async function orderRevenueInEur(amount: string, currency: string, date: string,
  request: typeof fetch = fetch, cacheDir = path.join(workspaceRoot, "data/exchange-rates")) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 0 || !/^[A-Z]{3}$/.test(currency) || !day.test(date))
    throw Error("Valor, moeda ou data inválida na encomenda Shopify.");
  const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  if (currency === "EUR") return { revenue_eur: round(value) };
  const file = path.join(cacheDir, `${currency}-EUR-${date}.json`);
  let rate: Rate | undefined;
  try { const saved = JSON.parse(await readFile(file, "utf8")); if (valid(saved, currency, date)) rate = saved; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT" && !(error instanceof SyntaxError)) throw error; }
  if (!rate) {
    const url = `https://api.frankfurter.dev/v2/providers/ecb/rate/${currency}/EUR?date=${date}`;
    const response = await request(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
    if (!response.ok) throw Error(`Não foi possível converter ${currency} para EUR (${date}). Nenhuma encomenda desta página foi importada.`);
    const result = await response.json() as Rate;
    if (!valid(result, currency, date)) throw Error("Câmbio de referência inválido ou desatualizado; encomendas não importadas.");
    rate = result;
    await mkdir(cacheDir, { recursive: true });
    await atomicWrite(file, JSON.stringify(rate));
  }
  return { revenue_eur: round(value * rate.rate),
    notes: `Shopify: ${amount} ${currency}. EUR por câmbio de referência BCE via Frankfurter: 1 ${currency} = ${rate.rate} EUR, data ${rate.date}.` };
}
