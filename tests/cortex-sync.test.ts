import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { plainProductName, readCortexLink, syncCortexCampaign, syncCortexProduct, type CortexRepository } from "../backend/services/cortexSync.js";
import { campaignFromAds } from "../backend/services/workflowAutomation.js";
import { brandInputs, bundleCosts, saveInputs, shopifyId, validateInputs } from "../backend/services/inputs.js";
import type { JobPaths } from "../backend/services/mediaJobs.js";

const ID = "a1b2c3d4e5f6a1b2c3d4e5f6";
const PNG = "data:image/png;base64," + (await sharp({ create: { width: 64, height: 64, channels: 3, background: "#ffffff" } }).png().toBuffer()).toString("base64");
const base = {
  competitors: [{ advertorialUrl: "https://shop.example/adv", salesPageUrl: "https://shop.example/sales" }],
  createBrand: true, symbol: true, sameProduct: true, locale: "nl-NL", currency: "EUR",
};

function fakeRepo() {
  const calls: string[] = [];
  const products: Record<string, any> = {}, campaigns: Record<string, any> = {};
  let n = 0;
  const repo: CortexRepository = {
    async insertProduct(fields) { const id = "p" + ++n; products[id] = { ...fields }; calls.push("insertProduct " + fields.name); return id; },
    async updateProduct(id, fields) { Object.assign(products[id], fields); calls.push("updateProduct " + fields.name); },
    async uploadImage(objectPath) { calls.push("upload " + objectPath); return "https://storage.example/" + objectPath; },
    async insertCampaign(fields) { const id = "c" + ++n; campaigns[id] = { ...fields }; calls.push("insertCampaign " + fields.name); return id; },
    async updateCampaign(id, fields) { Object.assign(campaigns[id], fields); calls.push("updateCampaign " + fields.name); },
  };
  return { repo, calls, products, campaigns };
}

test("the workflow forwards the selected store and currency on insert and update", async () => {
  const { root, paths } = await workspace();
  const storeId = "12345678-1234-4234-8234-123456789012";
  const selected: unknown[] = [];
  const { repo } = fakeRepo();
  const insert = repo.insertProduct, update = repo.updateProduct;
  repo.insertProduct = (fields, store) => { selected.push(store); return insert(fields); };
  repo.updateProduct = (id, fields, store) => { selected.push(store); return update(id, fields); };
  try {
    await saveInputs(paths.inputsDir, ID, validateInputs({ ...base, locale: "nb-NO", currency: "NOK", storeId }), "Norway", paths.projectsDir);
    await syncCortexProduct(ID, repo, paths, { create: true });
    assert.deepEqual(selected, [{ storeId, currency: "NOK" }, { storeId, currency: "NOK" }]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

async function workspace() {
  const root = await mkdtemp(path.join(tmpdir(), "cortex-"));
  const paths = { root, inputsDir: path.join(root, "data/inputs"), projectsDir: path.join(root, "projects") } as unknown as JobPaths;
  return { root, paths };
}

test("Product fields of the parameters are optional and validated", () => {
  assert.equal(validateInputs(base as any).product, undefined);
  const v = validateInputs({ ...base, product: { shopifyProductId: "gid://shopify/Product/8123456789012", unitCostEur: "4,20", defaultShippingEur: "", status: "" } } as any);
  assert.deepEqual(v.product, { status: "active", shopifyProductId: "8123456789012", unitCostEur: 4.2 });
  assert.equal(shopifyId("https://admin.shopify.com/store/x/products/8123456789012"), "8123456789012");
  assert.throws(() => validateInputs({ ...base, product: { unitCostEur: "-1" } } as any));
  assert.throws(() => validateInputs({ ...base, product: { status: "paused" } } as any));
  assert.equal(plainProductName(" Signalora™ "), "Signalora");
});

test("A new workflow creates its product, takes the brand name and creates one active campaign per market", async () => {
  const { root, paths } = await workspace();
  const record = await saveInputs(paths.inputsDir, ID, validateInputs({ ...base, productImage: PNG, product: { unitCostEur: 4.2, defaultShippingEur: 3.5 } } as any), "Signals Remover", paths.projectsDir);
  const { repo, calls, products, campaigns } = fakeRepo();

  // Parameters saved on an existing workflow (no create flag, no link): nothing happens.
  assert.equal(await syncCortexProduct(ID, repo, paths), null);
  assert.equal(calls.length, 0);

  const link = await syncCortexProduct(ID, repo, paths, { create: true });
  assert.equal(link!.productId, "p1");
  assert.deepEqual({ ...products.p1, image_url: undefined }, { name: "Signals Remover", shopify_product_id: null, bundle_costs_eur: null, unit_cost_eur: 4.2, default_shipping_eur: 3.5, status: "active", image_url: undefined });
  assert.match(products.p1.image_url, /^https:\/\/storage\.example\/products\/p1-[a-f0-9]{16}\.png$/);

  // Brand chosen: same row, plain name; the same photo is not uploaded again.
  await mkdir(path.join(root, "data/branding"), { recursive: true });
  await writeFile(path.join(root, "data/branding", ID + ".json"), JSON.stringify({ brandName: "Signalora™" }));
  await syncCortexProduct(ID, repo, paths);
  assert.equal(products.p1.name, "Signalora");
  assert.equal(calls.filter((c) => c.startsWith("insertProduct")).length, 1);
  assert.equal(calls.filter((c) => c.startsWith("upload")).length, 1);

  // Ads: the Meta file's inputs give the campaign; generating it again updates the same campaign.
  await mkdir(path.join(record.projectPath!, "run"), { recursive: true });
  await writeFile(path.join(record.projectPath!, "run/parameters-ads.json"), JSON.stringify({ inputs: { startDate: "2026-12-22", startTime: "00:00", dailyBudget: "100.00", websiteUrl: "https://www.louvidian.com/signalora/advertorial" } }));
  await campaignFromAds(ID, paths, repo);
  assert.deepEqual(Object.values(campaigns), [{ productId: "p1", name: "NL - Signalora", funnel_url: "https://www.louvidian.com/signalora/advertorial", started_on: "2026-12-22", daily_budget_eur: 100, status: "active" }]);
  await writeFile(path.join(record.projectPath!, "run/parameters-ads.json"), JSON.stringify({ inputs: { startDate: "2026-12-23", dailyBudget: "80", websiteUrl: "https://www.louvidian.com/signalora/advertorial" } }));
  await campaignFromAds(ID, paths, repo);
  assert.equal(Object.keys(campaigns).length, 1);
  assert.equal(Object.values(campaigns)[0].started_on, "2026-12-23");
  assert.equal((await readCortexLink(ID, paths))!.campaigns.NL.name, "NL - Signalora");
});

test("Cortex failures never stop the workflow and are retried on the next step", async () => {
  const { paths } = await workspace();
  await saveInputs(paths.inputsDir, ID, validateInputs(base as any), "Signals Remover", paths.projectsDir);
  const { repo, products } = fakeRepo();
  const broken: CortexRepository = { ...repo, insertProduct: async () => { throw Error("Supabase em baixo"); } };
  const failed = await syncCortexProduct(ID, broken, paths, { create: true });
  assert.equal(failed!.productId, null);
  assert.match(failed!.error!, /Supabase em baixo/);
  // The campaign step brings the product up first, now that the database answers.
  const link = await syncCortexCampaign(ID, { market: "NL", funnelUrl: "https://x.example/a", startDate: "2026-12-22", dailyBudget: 50 }, repo, paths);
  assert.equal(link!.productId, "p1");
  assert.equal(link!.error, null);
  assert.equal(products.p1.name, "Signals Remover");
  assert.ok(link!.campaigns.NL);
});

test("Workflows from before this feature never get a product or a campaign", async () => {
  const { paths } = await workspace();
  await saveInputs(paths.inputsDir, ID, validateInputs(base as any), "Old Product", paths.projectsDir);
  const { repo, calls } = fakeRepo();
  assert.equal(await syncCortexCampaign(ID, { market: "NL", funnelUrl: "https://x.example/a", startDate: "2026-12-22", dailyBudget: 50 }, repo, paths), null);
  assert.equal(calls.length, 0);
});

test("Total costs per bundle are all or none, reach the order import and never redo the brand", async () => {
  const bundles = [2, 4].map((quantity) => ({ quantity, price: 29.95, compareAtPrice: 60 }));
  const make = (bundleCostsEur: any) => validateInputs({ ...base, bundles, product: { bundleCostsEur } } as any);
  const costs = make({ "1": "6,44", "2": "7,34", "4": 9.1 });
  assert.deepEqual(costs.product!.bundleCostsEur, { "1": 6.44, "2": 7.34, "4": 9.1 });
  assert.equal(make({ "2": "", "4": "" }).product!.bundleCostsEur, undefined);
  assert.throws(() => make({ "2": 7.34 }), /falta: 4/);
  assert.throws(() => make({ "2": 0, "4": 1 }), /maior que zero/);
  assert.throws(() => make({ "13": 5 }));
  assert.deepEqual(brandInputs(costs), brandInputs(make({})));

  // Typed totals; unit cost + shipping summed here; the upsell's single unit only when no bundle has it.
  const upsell = { price: 19.95, compareAtPrice: 30 };
  assert.deepEqual(bundleCosts(costs), [{ quantity: 1, cost_eur: 6.44 }, { quantity: 2, cost_eur: 7.34 }, { quantity: 4, cost_eur: 9.1 }]);
  const summed = validateInputs({ ...base, bundles, upsell, product: { unitCostEur: 0.9, defaultShippingEur: 5.54 } } as any);
  assert.deepEqual(bundleCosts(summed), [{ quantity: 1, cost_eur: 6.44 }, { quantity: 2, cost_eur: 7.34 }, { quantity: 4, cost_eur: 9.14 }]);
  assert.equal(bundleCosts({ ...summed, upsell: undefined })!.length, bundles.length);
  assert.equal(bundleCosts(make({})), null);

  const { paths } = await workspace(), { repo, products } = fakeRepo();
  await saveInputs(paths.inputsDir, ID, costs, "Dentiva", paths.projectsDir);
  await syncCortexProduct(ID, repo, paths, { create: true });
  assert.deepEqual(products.p1.bundle_costs_eur, bundleCosts(costs));
  assert.ok(!("unit_cost_eur" in products.p1));
  await saveInputs(paths.inputsDir, ID, make({}), "Dentiva", paths.projectsDir);
  await syncCortexProduct(ID, repo, paths);
  assert.equal(products.p1.bundle_costs_eur, null);
});
