import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { clearShopifyTokenCache, shopifyConfiguration } from "../backend/configs/shopify.js";
import { buildShopifyProductCsv } from "../backend/services/shopifyProductCsv.js";
import { findStoreLinks, readStoreLinks, refreshStoreLinks } from "../backend/services/storeLinks.js";

const vars = { SHOPIFY_SHOP_DOMAIN: "nl.myshopify.com", SHOPIFY_SHOP_DOMAIN_NO: "no.myshopify.com", SHOPIFY_CLIENT_ID: "id", SHOPIFY_CLIENT_SECRET: "secret", SHOPIFY_ADMIN_ACCESS_TOKEN: "main-token", SHOPIFY_ADMIN_ACCESS_TOKEN_NO: "", SHOPIFY_CLIENT_ID_NO: "", SHOPIFY_CLIENT_SECRET_NO: "", SHOPIFY_API_VERSION: "2026-10" };
const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
beforeEach(() => { Object.assign(process.env, vars); clearShopifyTokenCache(); });
after(() => { for (const [k, v] of Object.entries(before)) v === undefined ? delete process.env[k] : (process.env[k] = v); clearShopifyTokenCache(); });

const inputs: any = { locale: "nb-NO", currency: "NOK", payments: "shopify", bundles: [{ quantity: 1, price: 1299, compareAtPrice: 2598 }, { quantity: 2, price: 2249, compareAtPrice: 4498 }] };
const product = { handle: "towels-1", name: "Towella" };
const variants = [{ legacyResourceId: "11", sku: "1_Towella", title: "1xTowella™", price: "1299.00" }, { legacyResourceId: "22", sku: "2_Towella", title: "2xTowella™", price: "2249.00" }];
function shop(over: { currency?: string; variants?: any[]; products?: any[]; ucp?: boolean; opens?: string; status?: number } = {}) {
  const hosts = new Set<string>();
  const request = (async (input: any) => {
    const url = new URL(String(input));
    hosts.add(url.host);
    if (url.pathname.endsWith("access_token")) return Response.json({ access_token: "t-" + url.host, expires_in: 86399 });
    if (url.pathname.endsWith("graphql.json")) return Response.json({ data: {
      shop: { name: "Lovidian", currencyCode: over.currency ?? "NOK", primaryDomain: { url: "https://no.example" } },
      products: { nodes: over.products ?? [{ handle: "towels-1", title: "Towella", status: "ACTIVE", variants: { nodes: over.variants ?? variants } }] },
      productVariants: { nodes: [] } } });
    if (url.pathname === "/.well-known/ucp") return over.ucp === false ? new Response("", { status: 404 }) : Response.json({ ucp: { capabilities: { "dev.ucp.shopping.permalink": [{ config: { endpoint: "https://no.example/buy" } }] } } });
    return new Response(null, { status: over.status ?? 303, headers: over.status ? {} : { location: over.opens ?? "/checkouts/cn/abc" } });
  }) as typeof fetch;
  return { request, hosts };
}

test("each bundle gets the checkout link of its variant, in the store of its market", async () => {
  const s = shop();
  const { links } = await findStoreLinks(inputs, product, s.request);
  assert.deepEqual(links, { 1: "https://no.example/buy/11:1?context/address_country=NO&context/language=nb-NO", 2: "https://no.example/buy/22:1?context/address_country=NO&context/language=nb-NO" });
  assert.deepEqual([...s.hosts].sort(), ["no.example", "no.myshopify.com"], "the Dutch store is never asked");
  assert.equal((await findStoreLinks(inputs, product, shop({ ucp: false }).request)).links[1], "https://no.example/cart/11:1");
});

test("markets without a store of their own use the main one, and its token goes nowhere else", () => {
  assert.equal(shopifyConfiguration("NL").domain, "nl.myshopify.com");
  assert.equal(shopifyConfiguration("NL").staticToken, "main-token");
  assert.equal(shopifyConfiguration("NO").domain, "no.myshopify.com");
  assert.equal(shopifyConfiguration("NO").staticToken, "");
});

test("nothing is sent while the store does not match the parameters", async () => {
  const fails = (over: Parameters<typeof shop>[0], message: RegExp) => assert.rejects(findStoreLinks(inputs, product, shop(over).request), message);
  await fails({ currency: "EUR" }, /está em EUR.*NOK/);
  await fails({ products: [] }, /ainda não está na loja/);
  await fails({ variants: [variants[0]] }, /falta a bundle de 2/);
  await fails({ variants: [variants[0], { ...variants[1], price: "2138.00" }] }, /2138\.00 na loja e 2249/);
  await fails({ opens: "/" }, /não abre.*Online Store/);
  await fails({ opens: "/password" }, /palavra-passe/);
  await fails({ status: 410 }, /não abre/);
});

test("links are kept for the same bundles only, and older products are left alone", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "links-")), id = "a".repeat(24), project = path.join(root, "projects/towels-nb-no");
  const paths: any = { root, inputsDir: path.join(root, "data/inputs"), projectsDir: path.join(root, "projects") };
  const write = (extra: any) => writeFile(path.join(project, "inputs.json"), JSON.stringify({ productId: id, productName: "Towels", projectFolder: "towels-nb-no", inputs: { competitors: [{ advertorialUrl: null, salesPageUrl: "https://example.com/p" }], createBrand: false, productImage: null, ...inputs, ...extra } }));
  try {
    await mkdir(path.join(project, "funil"), { recursive: true });
    await mkdir(path.join(root, "data/cortex"), { recursive: true });
    await mkdir(paths.inputsDir, { recursive: true });
    await writeFile(path.join(paths.inputsDir, id + ".json"), JSON.stringify({ productId: id, projectFolder: "towels-nb-no" }));
    await writeFile(path.join(root, "data/cortex", id + ".json"), JSON.stringify({ productName: "Towella", shopifyCsv: { handle: "towels-1" } }));
    await write({});
    const links = await refreshStoreLinks(id, paths, shop().request);
    assert.deepEqual(await readStoreLinks(project, inputs), links);
    assert.deepEqual(await refreshStoreLinks(id, paths, shop({ status: 429 }).request), links, "a busy store does not undo confirmed links");
    assert.equal(await readStoreLinks(project, { ...inputs, bundles: [{ quantity: 1, price: 999, compareAtPrice: 1998 }] }), undefined);
    await write({ payments: undefined });
    const none = shop({ products: [] });
    assert.equal(await refreshStoreLinks(id, paths, none.request), null);
    assert.equal(none.hosts.size, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("the product file is published only when the page sells through Shopify", () => {
  const published = (payments?: string) => buildShopifyProductCsv({ productId: "1", inputs: { ...inputs, payments } } as any, "Towella", "h").csv.split("\r\n")[1].split(",")[7];
  assert.deepEqual([published("shopify"), published("both"), published("stripe"), published()], ["true", "true", "false", "false"]);
});
