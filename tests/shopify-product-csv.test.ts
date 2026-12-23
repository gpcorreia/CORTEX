import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { workspaceRoot } from "../backend/config.js";
import { parseCsv } from "../backend/services/research.js";
import { saveInputs, validateInputs } from "../backend/services/inputs.js";
import { readCortexLink, syncCortexProduct, type CortexRepository } from "../backend/services/cortexSync.js";
import { SHOPIFY_PRODUCT_COLUMNS, SHOPIFY_PRODUCT_CSV, buildShopifyProductCsv, prepareShopifyBundleImages, shopifyCsvInfo } from "../backend/services/shopifyProductCsv.js";
import type { JobPaths } from "../backend/services/mediaJobs.js";
import { physicalOrderQuantity } from "../backend/services/orderQuantity.js";

const id = "1234567890abcdef12345678";
const inputs = validateInputs({
  competitors: [{ advertorialUrl: null, salesPageUrl: "https://example.com/product" }],
  createBrand: true, sameProduct: true, locale: "nl-NL", currency: "EUR", productImage: null,
  product: { unitCostEur: 4.2, defaultShippingEur: 3.95, status: "active" },
  bundles: [{ quantity: 1, price: 29.95, compareAtPrice: 60 }, { quantity: 3, price: 39.95, compareAtPrice: 120 }],
  upsell: { price: 19.95, compareAtPrice: 30 },
});
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "shopify-csv-"));
  const paths: JobPaths = { root, inputsDir: path.join(root, "data/inputs"), stateDir: path.join(root, "data/workflows"), projectsDir: path.join(root, "projects") };
  const record = await saveInputs(paths.inputsDir, id, inputs, 'Product, "Één"', paths.projectsDir);
  let inserted = 0;
  const repo: CortexRepository = {
    insertProduct: async () => { inserted++; return "db-product-1"; },
    updateProduct: async () => {}, uploadImage: async () => "https://storage.example/product.png",
    insertCampaign: async () => "campaign", updateCampaign: async () => {},
  };
  const csv = () => readFile(path.join(record.projectPath, SHOPIFY_PRODUCT_CSV), "utf8");
  const rows = async () => {
    const [columns, ...values] = parseCsv(await csv());
    return values.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]])));
  };
  return { root, paths, record, repo, csv, rows, insertions: () => inserted };
}

test("the Shopify CSV preserves the supplied header and automatically exports the parameter bundles after database success", async () => {
  const f = await fixture();
  try {
    const templateHeader = (await readFile(path.join(workspaceRoot, "products_export.csv"), "utf8")).split(/\r?\n/, 1)[0];
    assert.equal(SHOPIFY_PRODUCT_COLUMNS.join(","), templateHeader);
    await assert.rejects(f.csv(), { code: "ENOENT" });
    const link = await syncCortexProduct(id, f.repo, f.paths, { create: true });
    assert.equal(link?.shopifyCsv?.status, "ready");
    const rows = await f.rows();
    assert.equal(rows.length, 2);
    assert.equal(rows[0].Title, 'Product, "Één"');
    assert.deepEqual(rows.map(row => row["Variant Price"]), ["29.95", "39.95"]);
    assert.deepEqual(rows.map(row => row["Variant Compare At Price"]), ["60.00", "120.00"]);
    assert.deepEqual(rows.map(row => row["Cost per item"]), ["4.20", "12.60"]);
    assert.deepEqual(rows.map(row => row["Variant SKU"]), ['1_Product, "Één"', '3_Product, "Één"']);
    assert.deepEqual(rows.map(row => row["Option1 Value"]), ['1xProduct, "Één"™', '3xProduct, "Één"™']);
    assert.ok(rows.every(row => row.Handle === rows[0].Handle && row["Variant Fulfillment Service"] === "manual"));
    assert.equal(rows[0].Published, "false");
    assert.equal(rows[0].Status, "active");
    const state = shopifyCsvInfo(f.record, link, 'Product, "Één"');
    assert.equal(state.status, "ready");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("failed database creation leaves no CSV, and simultaneous retries create one product and stable variants", async () => {
  const f = await fixture();
  try {
    const broken = { ...f.repo, insertProduct: async () => { throw Error("Database unavailable"); } };
    await syncCortexProduct(id, broken, f.paths, { create: true });
    await assert.rejects(f.csv(), { code: "ENOENT" });
    await Promise.all([syncCortexProduct(id, f.repo, f.paths), syncCortexProduct(id, f.repo, f.paths)]);
    assert.equal(f.insertions(), 1);
    const before = await f.csv();
    await syncCortexProduct(id, f.repo, f.paths);
    assert.equal(await f.csv(), before);
    await mkdir(path.join(f.root, "data/branding"), { recursive: true });
    await writeFile(path.join(f.root, "data/branding", id + ".json"), JSON.stringify({ brandName: "NieuweNaam" }));
    const oldRows = await f.rows();
    await syncCortexProduct(id, f.repo, f.paths);
    const nextRows = await f.rows();
    assert.equal(nextRows[0].Title, "NieuweNaam");
    assert.equal(nextRows[0].Handle, oldRows[0].Handle);
    assert.deepEqual(nextRows.map(row => row["Variant SKU"]), ["1_NieuweNaam", "3_NieuweNaam"]);
    assert.deepEqual(nextRows.map(row => row["Option1 Value"]), ["1xNieuweNaam™", "3xNieuweNaam™"]);
    const history = await readdir(path.join(f.record.projectPath, "run/shopify-csv-history"));
    assert.equal(await readFile(path.join(f.record.projectPath, "run/shopify-csv-history", history[0]), "utf8"), before);
    assert.equal((await readCortexLink(id, f.paths))?.shopifyCsv?.status, "ready");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("changed parameters make an old export unavailable until synchronization succeeds", async () => {
  const f = await fixture();
  try {
    const link = await syncCortexProduct(id, f.repo, f.paths, { create: true });
    const changed = await saveInputs(f.paths.inputsDir, id, { ...inputs, bundles: [{ quantity: 1, price: 34.95, compareAtPrice: 60 }] }, undefined, f.paths.projectsDir);
    assert.equal(shopifyCsvInfo(changed, link, 'Product, "Één"').status, "pending");
    const updated = await syncCortexProduct(id, f.repo, f.paths);
    assert.equal(shopifyCsvInfo(changed, updated, 'Product, "Één"').status, "ready");
    assert.equal((await f.rows())[0]["Variant Price"], "34.95");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("Dentiva SKUs carry all units including free units and survive order quantity and COGS calculation", async () => {
  const f = await fixture();
  try {
    const record = { ...f.record, inputs: { ...inputs,
      product: { status: "active" as const, unitCostEur: 1.39 },
      bundles: [
        { quantity: 2, price: 29.95, compareAtPrice: 60, tag: "1+1 GRATIS" },
        { quantity: 4, price: 39.95, compareAtPrice: 120, tag: "2+2 GRATIS" },
        { quantity: 6, price: 49.95, compareAtPrice: 180, tag: "3+3 GRATIS" },
      ],
    } };
    const { csv } = buildShopifyProductCsv(record, "Dentiva", "dentiva");
    const [columns, ...values] = parseCsv(csv);
    const rows = values.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]])));
    assert.deepEqual(rows.map(row => row["Option1 Value"]), ["2xDentiva™", "4xDentiva™", "6xDentiva™"]);
    assert.deepEqual(rows.map(row => row["Variant SKU"]), ["2_Dentiva", "4_Dentiva", "6_Dentiva"]);
    assert.ok(rows.every(row => row["Option1 Name"] === "Bundle"));
    for (const [index, row] of rows.entries()) {
      const units = physicalOrderQuantity({ quantity: 2, sku: row["Variant SKU"], variantTitle: row["Option1 Value"] });
      assert.equal(units, [4, 8, 12][index]);
      assert.equal((units! * 1.39).toFixed(2), (Number(row["Cost per item"]) * 2).toFixed(2));
    }
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("pack photos follow manifest quantities, reuse content cache and isolate upload failures", async () => {
  const f = await fixture();
  try {
    await mkdir(path.join(f.record.projectPath, "brand"), { recursive: true });
    await writeFile(path.join(f.record.projectPath, "brand/a.webp"), "three-pack");
    await writeFile(path.join(f.record.projectPath, "brand/z.webp"), "one-pack");
    const bundles = [{ quantity: 3, path: "brand/a.webp" }, { quantity: 1, path: "brand/z.webp" }];
    let uploads = 0;
    const upload = async (objectPath: string) => { uploads++; return "https://images.example/" + objectPath; };
    const first = await prepareShopifyBundleImages(f.record, bundles, upload);
    assert.deepEqual(first.errors, []);
    assert.equal(uploads, 2);
    const cached = await prepareShopifyBundleImages(f.record, bundles, upload, first.images);
    assert.equal(uploads, 2);
    const [columns, ...values] = parseCsv(buildShopifyProductCsv(f.record, "Brand", "brand", undefined, cached.images).csv);
    const rows = values.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]])));
    assert.deepEqual(rows.map(row => row["Variant Image"]), [first.images[1].url, first.images[3].url]);
    assert.deepEqual(rows.map(row => row["Image Src"]), rows.map(row => row["Variant Image"]));
    await writeFile(path.join(f.record.projectPath, "brand/a.webp"), "updated-three-pack");
    const failed = await prepareShopifyBundleImages(f.record, bundles, async () => { throw Error("upload failed"); }, first.images);
    assert.equal(failed.images[1].url, first.images[1].url);
    assert.equal(failed.images[3], undefined);
    assert.equal(failed.errors.length, 1);
    assert.match(failed.errors[0], /Pack 3: upload failed/);
    await mkdir(path.join(f.root, "data/branding"), { recursive: true });
    await writeFile(path.join(f.root, "data/branding", id + ".json"), JSON.stringify({ brandName: "Brand", bundles }));
    const link = await syncCortexProduct(id, f.repo, f.paths, { create: true });
    assert.equal(link?.shopifyCsv?.status, "ready");
    assert.equal(Object.keys(link?.shopifyBundleImages ?? {}).length, 2);
    assert.ok((await f.rows()).every(row => row["Variant Image"] === "https://storage.example/product.png"));
  } finally { await rm(f.root, { recursive: true, force: true }); }
});
