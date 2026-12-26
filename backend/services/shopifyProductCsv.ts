import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite } from "./atomicWrite.js";
import type { Inputs } from "./inputs.js";
import { productSlug } from "./productProject.js";

// Column order matches the user's products_export.csv. Product data is never copied.
export const SHOPIFY_PRODUCT_COLUMNS = [
  "Handle", "Title", "Body (HTML)", "Vendor", "Product Category", "Type", "Tags", "Published",
  "Option1 Name", "Option1 Value", "Option1 Linked To", "Option2 Name", "Option2 Value", "Option2 Linked To",
  "Option3 Name", "Option3 Value", "Option3 Linked To", "Variant SKU", "Variant Grams", "Variant Inventory Tracker",
  "Variant Inventory Policy", "Variant Fulfillment Service", "Variant Price", "Variant Compare At Price",
  "Variant Requires Shipping", "Variant Taxable", "Unit Price Total Measure", "Unit Price Total Measure Unit",
  "Unit Price Base Measure", "Unit Price Base Measure Unit", "Variant Barcodes", "Image Src", "Image Position",
  "Image Alt Text", "Gift Card", "SEO Title", "SEO Description", "Color (product.metafields.shopify.color-pattern)",
  "Variant Image", "Variant Weight Unit", "Variant Tax Code", "Cost per item", "Status", "Variant Packed Length",
  "Variant Packed Width", "Variant Packed Height", "Variant Packed Dimension Unit",
] as const;
export const SHOPIFY_PRODUCT_CSV = "run/shopify-products.csv";
interface Parameters { productId: string; productName?: string; projectPath?: string; inputs: Inputs }
export type BundleImages = Record<number, { hash: string; url: string }>;

/** Use the branding manifest, never filename ordering, to associate pack photos. */
export async function prepareShopifyBundleImages(record: Parameters, bundles: { quantity: number; path: string }[], upload: (objectPath: string, bytes: Buffer, contentType: string) => Promise<string>, previous: BundleImages = {}) {
  const images: BundleImages = {};
  const errors: string[] = [];
  for (const bundle of record.inputs.bundles ?? []) {
    const photo = bundles.find(item => item.quantity === bundle.quantity);
    if (!photo || !record.projectPath) continue;
    try {
      const file = path.resolve(record.projectPath, photo.path);
      if (!file.startsWith(path.resolve(record.projectPath) + path.sep)) throw Error("Fotografia fora da pasta do produto.");
      const bytes = await readFile(file);
      const hash = digest(bytes);
      const ext = path.extname(file).toLowerCase();
      const type = ({ ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" } as Record<string, string>)[ext];
      if (!type) throw Error("Formato de fotografia não suportado.");
      const cached = previous[bundle.quantity];
      const url = cached?.hash === hash ? cached.url : await upload(`products/${record.productId}/pack-${bundle.quantity}-${hash.slice(0, 16)}${ext}`, bytes, type);
      if (!/^https?:\/\//i.test(url)) throw Error("A fotografia precisa de um URL público.");
      images[bundle.quantity] = { hash, url };
    } catch (error) { errors.push(`Pack ${bundle.quantity}: ${(error as Error).message}`); }
  }
  return { images, errors };
}
export interface ShopifyCsvState {
  status: "pending" | "ready" | "needs_bundles" | "failed";
  handle: string;
  signature: string;
  hash?: string;
  variantCount?: number;
  updatedAt: string;
  error?: string;
}
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const shopifyCsvSignature = (record: Parameters, name: string) =>
  digest(JSON.stringify({ inputs: record.inputs, name }));
const cell = (value: string) => /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;

export function buildShopifyProductCsv(record: Parameters, name: string, handle: string, imageUrl?: string, bundleImages: BundleImages = {}) {
  const bundles = record.inputs.bundles ?? [];
  if (!bundles.length) throw Error("Preenche as bundles nos parâmetros para gerar o CSV Shopify.");
  const variants = bundles.map(bundle => ({ ...bundle, label: `${bundle.quantity}x${name.replace(/™+$/, "")}™`, sku: `${bundle.quantity}_${name}` }));
  const lines = variants.map((variant, index) => {
    const row: Partial<Record<typeof SHOPIFY_PRODUCT_COLUMNS[number], string>> = {
      Handle: handle,
      "Option1 Name": "Bundle",
      "Option1 Value": variant.label,
      "Variant SKU": variant.sku,
      "Variant Inventory Policy": "continue",
      "Variant Fulfillment Service": "manual",
      "Variant Price": variant.price.toFixed(2),
      "Variant Compare At Price": variant.compareAtPrice.toFixed(2),
      "Variant Requires Shipping": "true",
      "Variant Taxable": "true",
      "Variant Weight Unit": "kg",
    };
    if (record.inputs.currency === "EUR" && record.inputs.product?.unitCostEur !== undefined)
      row["Cost per item"] = (record.inputs.product.unitCostEur * variant.quantity).toFixed(2);
    if (!index) Object.assign(row, {
      Title: name, Vendor: name,
      // A cart link only opens for a product published in the online store (Towella, 2026-12-26).
      Published: record.inputs.payments && record.inputs.payments !== "stripe" ? "true" : "false", "Gift Card": "false",
      Status: record.inputs.product?.status === "inactive" ? "draft" : record.inputs.product?.status ?? "active",
      ...(imageUrl ? { "Image Src": imageUrl, "Image Position": "1", "Image Alt Text": name } : {}),
    });
    const packImage = bundleImages[variant.quantity]?.url;
    if (packImage) Object.assign(row, {
      "Variant Image": packImage, "Image Src": packImage,
      "Image Position": String(index + 1), "Image Alt Text": variant.label,
    });
    return SHOPIFY_PRODUCT_COLUMNS.map(column => cell(row[column] ?? "")).join(",");
  });
  return { csv: SHOPIFY_PRODUCT_COLUMNS.join(",") + "\r\n" + lines.join("\r\n") + "\r\n", variantCount: variants.length };
}

/** Local export runs only after a successful Cortex product sync. History is content-addressed. */
export async function writeShopifyProductCsv(record: Parameters, name: string, imageUrl?: string, previous?: ShopifyCsvState, bundleImages: BundleImages = {}): Promise<ShopifyCsvState> {
  const handle = previous?.handle || `${productSlug(record.productName || name)}-${record.productId}`;
  const base = { handle, signature: shopifyCsvSignature(record, name), updatedAt: new Date().toISOString() };
  if (!record.inputs.bundles?.length) return { ...base, status: "needs_bundles" };
  try {
    if (!record.projectPath) throw Error("Pasta do produto indisponível.");
    const { csv, variantCount } = buildShopifyProductCsv(record, name, handle, imageUrl, bundleImages);
    const file = path.join(record.projectPath, SHOPIFY_PRODUCT_CSV);
    const old = await readFile(file, "utf8").catch(error => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (old !== csv) {
      if (old !== null) {
        const history = path.join(record.projectPath, "run/shopify-csv-history");
        await mkdir(history, { recursive: true });
        await writeFile(path.join(history, digest(old) + ".csv"), old, { flag: "wx" }).catch(error => {
          if (error.code !== "EEXIST") throw error;
        });
      }
      await mkdir(path.dirname(file), { recursive: true });
      await atomicWrite(file, csv);
    }
    return { ...base, status: "ready", hash: digest(csv), variantCount };
  } catch (error) {
    return { ...base, status: "failed", error: (error as Error).message };
  }
}

export function shopifyCsvInfo(record: Parameters, link: { productId: string | null; error: string | null; shopifyCsv?: ShopifyCsvState } | null, name: string) {
  const saved = link?.shopifyCsv;
  if (link?.error || !link?.productId)
    return { status: "pending_database", message: link?.error || "O CSV será criado depois de sincronizar o produto na base de dados." };
  if (!saved)
    return { status: "not_generated", message: "O CSV será criado na próxima sincronização dos parâmetros." };
  if (saved.status === "pending" || saved.signature !== shopifyCsvSignature(record, name))
    return { status: "pending", message: "A preparar o CSV com os parâmetros atuais." };
  if (saved.status !== "ready")
    return { status: saved.status, message: saved.error || "Preenche as bundles e guarda os parâmetros para criar o CSV Shopify." };
  return {
    status: "ready", message: `CSV Shopify criado em ${SHOPIFY_PRODUCT_CSV} · ${saved.variantCount} variantes · ${record.inputs.currency}`,
    file: SHOPIFY_PRODUCT_CSV,
  };
}
