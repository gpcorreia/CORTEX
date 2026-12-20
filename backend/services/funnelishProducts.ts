import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BundleInput, UpsellInput } from "./inputs.js";
import { listSteps, productImageFolder, type FunnelishApi } from "./funnelishApi.js";

/**
 * Products of the funnel steps (app.funnelish.com → funnel → step, not the page editor):
 * the Checkout step gets one product per bundle of the parameters sheet and the
 * Upsell-Purchase step gets the single-unit upsell. Same REST calls the app makes
 * (wfunnels/{f}/steps/{s}/products: POST create, PUT update, DELETE). The order bump
 * (Priority Shipping) and the automation (Shopify, linked by hand) are never touched.
 * A step is changed only while its products are still the template's ("… x Product™")
 * or exactly what we sent last time: hand edits are never overwritten.
 */

export interface StepProduct {
  id: number | null;
  name: string;
  price: number;
  is_ob?: boolean | null;
  order_index?: number;
  config?: string;
  display_price?: string;
  image_url?: string;
  [key: string]: unknown;
}

export interface DesiredProduct {
  name: string;
  price: number;
  displayPrice: string;
  tag: string;
  isDefault: boolean;
  image?: string;
}

export interface ProductsRecord {
  funnelId: number;
  offers: string;
  images: Record<string, string>;
  steps: Record<string, { stepId: number; status: "applied" | "skipped" | "failed"; message: string; sent: { id: number; name: string; price: number; display_price: string }[] }>;
  completedAt: string | null;
}

const language = (locale: string) => locale.toLowerCase().split(/[-_]/)[0];
const FREE: Record<string, string> = { en: "FREE", fr: "OFFERT", fi: "ILMAISEKSI", pt: "GRÁTIS" };
const SAVE: Record<string, string> = {
  nl: "BESPAAR", de: "SPAREN", en: "SAVE", fr: "ÉCONOMISEZ", es: "AHORRA", it: "RISPARMIA", pt: "POUPE",
  sv: "SPARA", da: "SPAR", nb: "SPAR", no: "SPAR", fi: "SÄÄSTÄ", pl: "OSZCZĘDZASZ",
};

/** Money as the template shows it: no spaces, euro sign first ("€39,95", "€80"). */
export function formatMoney(value: number, locale: string, currency: string) {
  const whole = Number.isInteger(value);
  const parts = new Intl.NumberFormat(locale, {
    style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2,
  }).formatToParts(value);
  const number = parts.filter((p) => !["currency", "literal"].includes(p.type)).map((p) => p.value).join("");
  const symbol = parts.find((p) => p.type === "currency")?.value ?? currency;
  if (currency === "EUR" || parts[0]?.type === "currency") return symbol + number;
  return number + "\u00a0" + symbol;
}

/** Site tag of a bundle: the user's tag, else 3 = 2+1 free / 5 = 3+2 free, else the saving. */
export function bundleTag(bundle: Pick<BundleInput, "quantity" | "price" | "compareAtPrice" | "tag">, locale: string, currency: string) {
  if (bundle.tag?.trim()) return bundle.tag.trim();
  const lang = language(locale);
  if (bundle.quantity === 3 || bundle.quantity === 5) {
    const free = Math.floor(bundle.quantity / 2);
    return `${bundle.quantity - free}+${free} ${FREE[lang] ?? "GRATIS"}`;
  }
  const saving = Math.round(bundle.compareAtPrice - bundle.price);
  return `${SAVE[lang] ?? "SAVE"} ${formatMoney(saving, locale, currency)}`;
}

/** The template's price block: struck compare price, then the price in red. */
export function displayPrice(price: number, compareAtPrice: number, locale: string, currency: string, heading = "h3") {
  return `<p style="text-align: right;"><s>${formatMoney(compareAtPrice, locale, currency)}</s>,-</p>` +
    `<${heading} style="text-align: right;"><span style="color: rgb(225, 60, 57);"><strong>${formatMoney(price, locale, currency)}</strong></span></${heading}>`;
}

export function desiredCheckout(bundles: BundleInput[], brand: string, locale: string, currency: string, images: Record<number, string> = {}): DesiredProduct[] {
  const sorted = [...bundles].sort((a, b) => a.quantity - b.quantity);
  const preferred = sorted.some((b) => b.quantity === 2) ? 2 : sorted[0]?.quantity;
  return sorted.map((b) => ({
    name: `${b.quantity} x ${brand}™`,
    price: b.price,
    displayPrice: displayPrice(b.price, b.compareAtPrice, locale, currency),
    tag: bundleTag(b, locale, currency),
    isDefault: b.quantity === preferred,
    image: images[b.quantity],
  }));
}

export function desiredUpsell(upsell: UpsellInput, brand: string, locale: string, currency: string, image?: string): DesiredProduct[] {
  return [{ name: `1 x ${brand}™`, price: upsell.price, displayPrice: displayPrice(upsell.price, upsell.compareAtPrice, locale, currency, "h4"), tag: "", isDefault: true, image }];
}

const TEMPLATE_PRODUCT = /\bProduct™?\s*$/i;
const isTemplate = (p: StepProduct) => TEMPLATE_PRODUCT.test(p.name) || /istockphoto/i.test(p.image_url ?? "");
const sameAsSent = (p: StepProduct, sent: ProductsRecord["steps"][string]["sent"] = []) =>
  sent.some((s) => s.id === p.id && s.name === p.name && s.price === p.price && s.display_price === p.display_price);

function parseConfig(config: unknown): Record<string, unknown> {
  try { return typeof config === "string" && config ? JSON.parse(config) : {}; } catch { return {}; }
}

export type ProductOp =
  | { kind: "put"; product: StepProduct }
  | { kind: "post"; product: StepProduct }
  | { kind: "delete"; id: number };

/**
 * Plan the calls for one step. Returns null (and a reason) when the products were edited by hand.
 * The order bump stays first; the bundles follow in ascending quantity.
 */
export function planStep(current: StepProduct[], desired: DesiredProduct[], colour: string | undefined, previous?: ProductsRecord["steps"][string]["sent"]):
  { ops: ProductOp[]; reason?: undefined } | { ops: null; reason: string } {
  const slots = current.filter((p) => !p.is_ob).sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  const edited = slots.filter((p) => !isTemplate(p) && !sameAsSent(p, previous));
  if (edited.length) return { ops: null, reason: `produtos alterados à mão (${edited.map((p) => p.name).join(", ")}); não foram mexidos` };
  if (!slots.length) return { ops: null, reason: "o step não tem um produto do template para copiar" };
  const offset = current.some((p) => p.is_ob) ? 1 : 0;
  const ops: ProductOp[] = desired.map((want, index) => {
    const base = slots[index] ?? slots[slots.length - 1];
    const config = { ...parseConfig(base.config), tag: want.tag, default: want.isDefault, ...(colour ? { color: colour } : {}) };
    const product: StepProduct = {
      ...base,
      id: slots[index] ? base.id : null,
      name: want.name,
      price: want.price,
      display_price: want.displayPrice,
      config: JSON.stringify(config),
      order_index: index + offset,
      ...(want.image ? { image_url: want.image } : {}),
    };
    return slots[index] ? { kind: "put", product } : { kind: "post", product };
  });
  for (const extra of slots.slice(desired.length)) if (extra.id) ops.push({ kind: "delete", id: extra.id });
  return { ops };
}

export interface ApplyInput {
  funnelId: number;
  projectPath: string;
  brand: string;
  locale: string;
  currency: string;
  colour?: string;
  bundles?: BundleInput[];
  upsell?: UpsellInput;
  /** Project-relative bundle photos by quantity (brand/pack-N-lifestyle-rR.webp). */
  bundleImages: Record<number, string>;
  /** Project-relative product master, the upsell image when there is no single-unit bundle. */
  master?: string;
}

const recordFile = (projectPath: string) => path.join(projectPath, "funil", "funnelish-products.json");
export async function readProductsRecord(projectPath: string): Promise<ProductsRecord | null> {
  return readFile(recordFile(projectPath), "utf8").then((t) => JSON.parse(t), () => null);
}
export const offersFingerprint = (input: Pick<ApplyInput, "bundles" | "upsell" | "brand" | "colour" | "bundleImages">) =>
  createHash("sha256").update(JSON.stringify([input.bundles ?? [], input.upsell ?? null, input.brand, input.colour ?? "", input.bundleImages])).digest("hex").slice(0, 16);

/** Set the Checkout and Upsell-Purchase products of the funnel. Never publishes. */
export async function applyStepProducts(api: FunnelishApi, input: ApplyInput, log: (m: string) => void = () => undefined): Promise<ProductsRecord> {
  const previous = await readProductsRecord(input.projectPath);
  const record: ProductsRecord = {
    funnelId: input.funnelId,
    offers: offersFingerprint(input),
    images: previous?.funnelId === input.funnelId ? { ...previous.images } : {},
    steps: {},
    completedAt: null,
  };
  const save = () => writeFile(recordFile(input.projectPath), JSON.stringify(record, null, 2) + "\n");
  const folder = input.brand ? await productImageFolder(api, input.brand).catch(() => 0) : 0;
  const upload = async (relative?: string) => {
    if (!relative) return undefined;
    const bytes = await readFile(path.join(input.projectPath, relative)).catch(() => null);
    if (!bytes) return undefined;
    const key = relative + "#" + createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    if (!record.images[key]) {
      const ext = path.extname(relative).toLowerCase();
      const type = ext === ".webp" ? "image/webp" : ext === ".png" ? "image/png" : "image/jpeg";
      record.images[key] = await api.uploadImage(bytes, path.basename(relative), type, folder);
    }
    return record.images[key];
  };
  const steps = await listSteps(api, input.funnelId);
  const work: { key: string; step: any; desired: () => Promise<DesiredProduct[]> }[] = [];
  const checkout = steps.find((s) => s.type === 1 || /checkout/i.test(s.name) && !/upsell/i.test(s.name));
  const upsellStep = steps.find((s) => s.type === 2 || /upsell.*purchase/i.test(s.name));
  if (input.bundles?.length && checkout)
    work.push({ key: "checkout", step: checkout, desired: async () => {
      const images: Record<number, string> = {};
      for (const b of input.bundles!) {
        const url = await upload(input.bundleImages[b.quantity]).catch(() => undefined);
        if (url) images[b.quantity] = url;
      }
      return desiredCheckout(input.bundles!, input.brand, input.locale, input.currency, images);
    } });
  if (input.upsell && upsellStep)
    work.push({ key: "upsell", step: upsellStep, desired: async () =>
      desiredUpsell(input.upsell!, input.brand, input.locale, input.currency,
        await upload(input.bundleImages[1] ?? input.master).catch(() => undefined)) });
  if (input.bundles?.length && !checkout) record.steps.checkout = { stepId: 0, status: "failed", message: "Step Checkout não encontrado.", sent: [] };
  if (input.upsell && !upsellStep) record.steps.upsell = { stepId: 0, status: "failed", message: "Step Upsell-Purchase não encontrado.", sent: [] };

  for (const { key, step, desired } of work) {
    const label = key === "checkout" ? "Checkout" : "Upsell-Purchase";
    try {
      const detail = await api.get<{ products?: StepProduct[] }>(`/wfunnels/${input.funnelId}/steps/${step.id}?include=products_pages`);
      const current = detail.products ?? [];
      const plan = planStep(current, await desired(), key === "checkout" ? input.colour : undefined,
        previous?.funnelId === input.funnelId ? previous.steps[key]?.sent : undefined);
      if (!plan.ops) {
        record.steps[key] = { stepId: step.id, status: "skipped", message: `${label}: ${plan.reason}.`, sent: previous?.steps[key]?.sent ?? [] };
        log(record.steps[key].message);
        continue;
      }
      const sent: ProductsRecord["steps"][string]["sent"] = [];
      for (const op of plan.ops) {
        const base = `/wfunnels/${input.funnelId}/steps/${step.id}/products`;
        if (op.kind === "delete") {
          const r = await api.delete(`${base}/${op.id}`);
          if (r.status >= 300) throw Error(`DELETE produto ${op.id}: HTTP ${r.status}`);
          continue;
        }
        const r = op.kind === "put" ? await api.put<StepProduct>(base, op.product) : await api.post<StepProduct>(base, op.product);
        if (r.status >= 300) throw Error(`${op.kind.toUpperCase()} "${op.product.name}": HTTP ${r.status}`);
      }
      // Record what Funnelish now holds (ids of created products included).
      const after = (await api.get<{ products?: StepProduct[] }>(`/wfunnels/${input.funnelId}/steps/${step.id}?include=products_pages`)).products ?? [];
      for (const op of plan.ops) {
        if (op.kind === "delete") continue;
        const found = after.find((p) => !p.is_ob && p.name === op.product.name && p.price === op.product.price);
        if (!found?.id) throw Error(`"${op.product.name}" não aparece no step depois de gravado.`);
        sent.push({ id: found.id, name: found.name, price: found.price, display_price: found.display_price ?? "" });
      }
      record.steps[key] = { stepId: step.id, status: "applied", message: `${label}: ${sent.map((s) => `${s.name} ${s.price}`).join(" · ")}.`, sent };
      log(record.steps[key].message);
    } catch (error) {
      record.steps[key] = { stepId: step.id, status: "failed", message: `${label}: ${(error as Error).message}`, sent: [] };
      log(record.steps[key].message);
    }
    await save();
  }
  if (Object.values(record.steps).every((s) => s.status !== "failed")) record.completedAt = new Date().toISOString();
  await save();
  return record;
}
