// Shopify Payments: every bundle on the sales page opens the checkout with its variant. The
// variants come from the CSV of section 1 (handle and SKU "2_Marca"), imported by the user, so
// the links are looked up right before the pages are sent and checked against the parameters.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite } from "./atomicWrite.js";
import { shopifyConfiguration, shopifyQuery } from "../configs/shopify.js";
import { readInputs, type Inputs } from "./inputs.js";
import type { JobPaths } from "./mediaJobs.js";

type Variant = { legacyResourceId: string; sku: string | null; title: string; price: string };
type Product = { handle: string; title: string; status: string; variants: { nodes: Variant[] } };
export type LinkInputs = Pick<Inputs, "bundles" | "locale" | "currency">;
interface SavedLinks { key: string; shop: string; links: Record<number, string>; checkedAt: string }

const FILE = "funil/shopify-links.json";
export const marketCountry = (locale: string) => (locale.split("-")[1] ?? "").toUpperCase();
const keyOf = (inputs: LinkInputs) => JSON.stringify([shopifyConfiguration(marketCountry(inputs.locale)).domain, inputs.locale, inputs.currency, (inputs.bundles ?? []).map((b) => [b.quantity, b.price])]);
const saved = (projectPath: string): Promise<SavedLinks | null> => readFile(path.join(projectPath, FILE), "utf8").then(JSON.parse, () => null);

/** Links found for these same bundles, prices and store; undefined when there are none. */
export async function readStoreLinks(projectPath: string, inputs: LinkInputs) {
  const file = await saved(projectPath);
  try { return file && file.key === keyOf(inputs) ? file.links : undefined; } catch { return undefined; }
}

/** The variant of each bundle in the store, or the reason why the page cannot be sent yet. */
export async function findStoreLinks(inputs: LinkInputs, product: { handle: string; name: string }, request: typeof fetch = fetch) {
  const country = marketCountry(inputs.locale), bundles = inputs.bundles ?? [];
  const ask = <T>(query: string, variables: Record<string, unknown>) => shopifyQuery<T>(query, variables, request, country);
  const fields = "handle title status variants(first: 100) { nodes { legacyResourceId sku title price } }";
  const quote = (s: string) => `"${s.replace(/["\\]/g, "")}"`;
  const data = await ask<{ shop: { name: string; currencyCode: string; primaryDomain: { url: string } }; products: { nodes: Product[] } }>(
    `query Links($filter: String!) { shop { name currencyCode primaryDomain { url } } products(first: 5, query: $filter) { nodes { ${fields} } } }`,
    { filter: `handle:${quote(product.handle)}` });
  const { shop } = data, site = new URL(shop.primaryDomain.url).origin, store = `${shop.name} (${new URL(site).host})`;
  if (shop.currencyCode !== inputs.currency) throw Error(`A loja ${store} está em ${shop.currencyCode} e os preços dos parâmetros em ${inputs.currency}. Muda a moeda da loja (Settings → General) antes de enviar.`);
  let found = data.products.nodes.find((p) => p.handle === product.handle);
  if (!found) {
    const sku = `${bundles[0]?.quantity}_${product.name}`;
    const bySku = await ask<{ productVariants: { nodes: { sku: string; product: Product }[] } }>(
      `query Sku($filter: String!) { productVariants(first: 5, query: $filter) { nodes { sku product { ${fields} } } } }`, { filter: `sku:${quote(sku)}` });
    const same = bySku.productVariants.nodes.filter((v) => v.sku === sku);
    if (new Set(same.map((v) => v.product.handle)).size > 1) throw Error(`Há mais de um produto com o SKU ${sku} na loja ${store}. Deixa só um.`);
    found = same[0]?.product;
  }
  if (!found) throw Error(`O produto ${product.name} ainda não está na loja ${store}. Importa o ficheiro run/shopify-products.csv no Shopify.`);
  if (found.status !== "ACTIVE") throw Error(`O produto ${found.title} não está ativo na loja ${store}.`);
  const problems: string[] = [], variants: Record<number, string> = {};
  for (const b of bundles) {
    const own = found.variants.nodes.filter((v) => Number((v.sku?.match(/^(\d+)_/) ?? v.title.match(/^(\d+)\s*x/i))?.[1]) === b.quantity);
    if (own.length !== 1) problems.push(own.length ? `bundle de ${b.quantity} repetida` : `falta a bundle de ${b.quantity}`);
    else if (Math.abs(Number(own[0].price) - b.price) > 0.005) problems.push(`a bundle de ${b.quantity} custa ${own[0].price} na loja e ${b.price} nos parâmetros`);
    else variants[b.quantity] = own[0].legacyResourceId;
  }
  if (problems.length) throw Error(`${found.title} na loja ${store}: ${problems.join("; ")}. Corrige no Shopify ou nos parâmetros.`);
  // The store lists where its checkout links live; older stores only have /cart/.
  const endpoint = await request(site + "/.well-known/ucp", { signal: AbortSignal.timeout(10_000) }).then((r) => r.json())
    .then((p: any) => p?.ucp?.capabilities?.["dev.ucp.shopping.permalink"]?.[0]?.config?.endpoint, () => undefined);
  const buy = typeof endpoint === "string" && /^https:\/\//.test(endpoint) ? endpoint.replace(/\/$/, "") : "";
  const link = (id: string) => buy ? `${buy}/${id}:1?context/address_country=${country}&context/language=${inputs.locale}` : `${site}/cart/${id}:1`;
  const links = Object.fromEntries(Object.entries(variants).map(([q, id]) => [q, link(id)])) as Record<number, string>;
  await opensCheckout(Object.values(links)[0], found.title, store, request);
  return { shop: site, links };
}

/** The store must take the link to a checkout. One bundle is enough: publishing is per product. */
async function opensCheckout(url: string, title: string, store: string, request: typeof fetch) {
  let at = url;
  for (let i = 0; i < 4; i++) {
    const r = await request(at, { redirect: "manual", signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!r || r.status === 429 || r.status >= 500) throw Object.assign(Error(`Não consegui confirmar que o link do checkout de ${title} abre (a loja não respondeu). Tenta outra vez daqui a uns minutos.`), { status: 502 });
    const next = r.headers.get("location");
    const target = next ? new URL(next, at) : new URL(at);
    if (/\/checkouts?\//.test(target.pathname)) return;
    if (/\/password/.test(target.pathname)) throw Error(`A loja ${store} ainda tem a página protegida por palavra-passe. Retira-a em Online Store → Preferences.`);
    if (!next || target.pathname === "/") break;
    at = target.href;
  }
  throw Error(`O link do checkout de ${title} não abre na loja ${store}. Confirma que o produto está publicado no canal Online Store e disponível no mercado.`);
}

/** Runs when section 5 starts. Only for products whose parameters chose Shopify Payments: the
 *  older ones, without a choice, keep going with the buttons to fill in by hand. */
export async function refreshStoreLinks(id: string, paths: JobPaths, request: typeof fetch = fetch) {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir), inputs = record?.inputs;
  if (!record?.projectPath || !inputs?.bundles?.length || !inputs.payments || inputs.payments === "stripe") return null;
  const cortex = await readFile(path.join(paths.root, "data/cortex", id + ".json"), "utf8").then(JSON.parse, () => null);
  const brand = await readFile(path.join(paths.root, "data/branding", id + ".json"), "utf8").then(JSON.parse, () => null);
  const name = cortex?.productName || String(brand?.brandName || record.productName || "").replace(/™+$/, "").trim();
  try {
    const { shop, links } = await findStoreLinks(inputs, { handle: cortex?.shopifyCsv?.handle ?? "", name }, request);
    await atomicWrite(path.join(record.projectPath, FILE), JSON.stringify({ key: keyOf(inputs), shop, links, checkedAt: new Date().toISOString() } satisfies SavedLinks, null, 2) + "\n");
    return links;
  } catch (error) {
    // The store not answering does not undo links already confirmed for these bundles.
    const known = (error as { status?: number }).status === 502 ? await readStoreLinks(record.projectPath, inputs) : undefined;
    if (known) return known;
    throw error;
  }
}
