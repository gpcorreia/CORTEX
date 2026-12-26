import type { StoreSelection } from "../repositories/store.repository.js";
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite } from "./atomicWrite.js";
import { bundleCosts, readInputs, type BundleCost } from "./inputs.js";
import { jobPaths, type JobPaths } from "./mediaJobs.js";
import { prepareShopifyBundleImages, shopifyCsvSignature, writeShopifyProductCsv, type BundleImages, type ShopifyCsvState } from "./shopifyProductCsv.js";

/**
 * The workflow is where products and campaigns are born in Cortex (user, 2026-12-20):
 * saving the parameters creates the product (ec_products) with what is known then
 * (Shopify id, total cost of each bundle, status, product photo); choosing the brand in
 * Brand & Media renames it (no ™, no market); the Ads session, once the funnel exists and the
 * Meta file is generated, creates the campaign (ec_campaigns, active, "NL - Brand", funnel URL,
 * start date, daily budget). Each step only creates once and updates afterwards.
 * Workflows saved before this keep working without a product row. Failures never stop the
 * workflow: they are kept in data/cortex/<id>.json and the next save tries again.
 */

export interface CortexRepository {
  insertProduct(fields: ProductRow & { name: string }, store?: StoreSelection): Promise<string>;
  updateProduct(id: string, fields: ProductRow, store?: StoreSelection): Promise<void>;
  uploadImage(objectPath: string, bytes: Buffer, contentType: string): Promise<string>;
  insertCampaign(fields: CampaignRow & { productId: string }): Promise<string>;
  updateCampaign(id: string, fields: CampaignRow): Promise<void>;
}
export interface ProductRow {
  name?: string;
  shopify_product_id?: string | null;
  unit_cost_eur?: number;
  default_shipping_eur?: number;
  bundle_costs_eur?: BundleCost[] | null;
  status?: "active" | "inactive" | "archived";
  image_url?: string | null;
}
export interface CampaignRow {
  name: string;
  funnel_url: string;
  started_on: string;
  daily_budget_eur: number;
  status: "active";
}
export interface CortexLink {
  productId: string | null;
  productName: string | null;
  /** Hash of the image already uploaded (the photo or the master). */
  image: string | null;
  imageUrl?: string;
  shopifyCsv?: ShopifyCsvState;
  shopifyBundleImages?: BundleImages;
  shopifyImageErrors?: string[];
  campaigns: Record<string, { id: string; name: string; updatedAt: string }>;
  error: string | null;
  updatedAt: string;
}

const linkFile = (id: string, paths: JobPaths) => path.join(paths.root, "data", "cortex", id + ".json");
export async function readCortexLink(id: string, paths: JobPaths = jobPaths): Promise<CortexLink | null> {
  return readFile(linkFile(id, paths), "utf8").then((t) => JSON.parse(t), () => null);
}
async function saveLink(id: string, paths: JobPaths, link: CortexLink) {
  link.updatedAt = new Date().toISOString();
  await mkdir(path.dirname(linkFile(id, paths)), { recursive: true });
  await atomicWrite(linkFile(id, paths), JSON.stringify(link, null, 2) + "\n");
}
const emptyLink = (): CortexLink => ({ productId: null, productName: null, image: null, campaigns: {}, error: null, updatedAt: "" });

/** "Signalora™" → "Signalora": Cortex keeps the plain name, without symbol or market. */
export const plainProductName = (name: string) => name.replace(/[™®©]/g, "").replace(/\s+/g, " ").trim();

async function brandFile(id: string, paths: JobPaths): Promise<{ brandName?: string; master?: string; bundles?: { quantity: number; path: string }[] } | null> {
  return readFile(path.join(paths.root, "data", "branding", id + ".json"), "utf8").then((t) => JSON.parse(t), () => null);
}

/** The product photo of the parameters (data URL), else the brand master once it exists. */
async function productImage(id: string, paths: JobPaths, photo: string | null, projectPath?: string) {
  const data = photo?.match(/^data:(image\/(png|jpe?g|webp));base64,(.+)$/);
  if (data) return { bytes: Buffer.from(data[3], "base64"), contentType: data[1], ext: data[2].replace("jpeg", "jpg") };
  const master = (await brandFile(id, paths))?.master;
  if (!master || !projectPath) return null;
  const bytes = await readFile(path.join(projectPath, master)).catch(() => null);
  if (!bytes) return null;
  const ext = path.extname(master).slice(1).toLowerCase() || "png";
  return { bytes, contentType: ext === "webp" ? "image/webp" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/png", ext };
}

/** Create or update the workflow's product from the parameters (and the brand, when chosen).
 *  Only new workflows get a row: `create` is set when the parameters are saved before any
 *  download; later steps only update a workflow that already has its link. */
const productSyncs = new Map<string, Promise<CortexLink | null>>();
export async function syncCortexProduct(id: string, repo: CortexRepository, paths: JobPaths = jobPaths, opts: { create?: boolean } = {}) {
  const key = linkFile(id, paths);
  const work = (productSyncs.get(key) ?? Promise.resolve()).catch(() => null)
    .then(() => syncProduct(id, repo, paths, opts));
  productSyncs.set(key, work);
  try { return await work; }
  finally { if (productSyncs.get(key) === work) productSyncs.delete(key); }
}

async function syncProduct(id: string, repo: CortexRepository, paths: JobPaths, opts: { create?: boolean }) {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  if (!record) return null;
  const known = await readCortexLink(id, paths);
  if (!known && !opts.create) return null;
  const link = known ?? emptyLink();
  try {
    const brand = await brandFile(id, paths);
    const name = plainProductName(brand?.brandName || record.productName || "") || "Produto sem nome";
    const p = record.inputs.product;
    const costs = bundleCosts(record.inputs);
    const fields: ProductRow = {
      name,
      shopify_product_id: p?.shopifyProductId ?? null,
      bundle_costs_eur: costs,
      // The two older columns are only for products without the bundle table.
      ...(costs ? {} : { unit_cost_eur: p?.unitCostEur ?? 0, default_shipping_eur: p?.defaultShippingEur ?? 0 }),
      status: p?.status ?? "active",
    };
    const image = await productImage(id, paths, record.inputs.productImage, record.projectPath);
    const imageHash = image ? createHash("sha256").update(image.bytes).digest("hex").slice(0, 16) : null;
    const store = { storeId: record.inputs.storeId, currency: record.inputs.currency };
    if (!link.productId) link.productId = await repo.insertProduct({ ...fields, name }, store);
    if (image && imageHash !== link.image) {
      fields.image_url = await repo.uploadImage(`products/${link.productId}-${imageHash}.${image.ext}`, image.bytes, image.contentType);
      link.image = imageHash;
      link.imageUrl = fields.image_url;
    }
    if (image && imageHash === link.image && link.imageUrl) fields.image_url = link.imageUrl;
    await repo.updateProduct(link.productId, fields, store);
    link.productName = name;
    link.error = null;
  } catch (error) {
    link.error = "Produto no Cortex: " + (error as Error).message;
    console.warn(link.error);
  }
  const previousCsv = link.shopifyCsv;
  if (!link.error && link.productId && link.productName) link.shopifyCsv = {
    status: "pending", handle: previousCsv?.handle || "",
    signature: shopifyCsvSignature(record, link.productName), updatedAt: new Date().toISOString(),
  };
  await saveLink(id, paths, link);
  if (!link.error && link.productId && link.productName) {
    const packs = await prepareShopifyBundleImages(record, (await brandFile(id, paths))?.bundles ?? [],
      (objectPath, bytes, type) => repo.uploadImage(objectPath, bytes, type), link.shopifyBundleImages);
    link.shopifyBundleImages = packs.images;
    link.shopifyImageErrors = packs.errors;
    link.shopifyCsv = await writeShopifyProductCsv(record, link.productName, link.imageUrl, previousCsv, packs.images);
    await saveLink(id, paths, link);
  }
  return link;
}

export interface CampaignInput {
  /** Market code shown first in the name ("NL"). */
  market: string;
  funnelUrl: string;
  startDate: string;
  dailyBudget: number;
}

/** Create (or update) the market's campaign; needs the product row (created with the parameters). */
export async function syncCortexCampaign(id: string, input: CampaignInput, repo: CortexRepository, paths: JobPaths = jobPaths) {
  let link = await readCortexLink(id, paths);
  if (!link) return null; // workflow from before this feature: no product, no campaign
  // A row that failed before, or a name not taken yet: bring the product up to date first.
  if (!link.productId || link.error) link = await syncCortexProduct(id, repo, paths);
  if (!link?.productId) return link;
  try {
    const name = `${input.market.toUpperCase()} - ${link.productName}`;
    const fields: CampaignRow = { name, funnel_url: input.funnelUrl, started_on: input.startDate, daily_budget_eur: input.dailyBudget, status: "active" };
    const known = link.campaigns[input.market];
    if (known) await repo.updateCampaign(known.id, fields);
    else link.campaigns[input.market] = { id: await repo.insertCampaign({ ...fields, productId: link.productId }), name, updatedAt: "" };
    link.campaigns[input.market].name = name;
    link.campaigns[input.market].updatedAt = new Date().toISOString();
    link.error = null;
  } catch (error) {
    link.error = "Campanha no Cortex: " + (error as Error).message;
    console.warn(link.error);
  }
  await saveLink(id, paths, link);
  return link;
}
