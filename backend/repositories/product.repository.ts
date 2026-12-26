import { resolveStore, assertProductStoreChange, type StoreSelection } from "./store.repository.js";
import { supabase } from "../configs/supabase.js";
import type { CandidateInput, CandidatePayload } from "../services/productResearchCandidates.js";
import { downloadImage, PRODUCT_RESEARCH_BUCKET, type ImageStore } from "../services/productResearchImages.js";

let bucketReady: Promise<void> | undefined;
function ensureImageBucket() {
  bucketReady ??= (async () => {
    const found = await supabase.storage.getBucket(PRODUCT_RESEARCH_BUCKET);
    if (found.data) return;
    const created = await supabase.storage.createBucket(PRODUCT_RESEARCH_BUCKET, { public: true });
    if (created.error && !/exist/i.test(created.error.message)) throw new Error(`Erro ao criar o armazenamento de imagens: ${created.error.message}`);
  })().catch((error) => { bucketReady = undefined; throw error; });
  return bucketReady;
}

export const productResearchImageStore: ImageStore = {
  fetchImage: downloadImage,
  async upload(path, bytes, contentType) {
    await ensureImageBucket();
    const { error } = await supabase.storage.from(PRODUCT_RESEARCH_BUCKET).upload(path, bytes, { contentType, upsert: true, cacheControl: "31536000" });
    if (error) throw new Error(`Erro ao guardar a imagem: ${error.message}`);
    return supabase.storage.from(PRODUCT_RESEARCH_BUCKET).getPublicUrl(path).data.publicUrl;
  },
};

type Product = {
  id: string;
  store_id: string;
  name: string;
  sku: string;
  shopify_product_id: string;
  supplier_url: string;
  unit_cost_eur: number;
  default_shipping_eur: number;
  /** Total cost (product + shipping) of each bundle; null: use the two fields above. */
  bundle_costs_eur?: { quantity: number; cost_eur: number }[] | null;
  status: "active" | "inactive";
  image_url: string | null;
};

export type ProductCost = Pick<
  Product,
  "shopify_product_id" | "unit_cost_eur" | "default_shipping_eur"
>;

export type ProductOrderMapping = Pick<
  Product,
  | "id"
  | "store_id"
  | "shopify_product_id"
  | "unit_cost_eur"
  | "default_shipping_eur"
  | "bundle_costs_eur"
>;

/** PostgREST's "unknown column" while scripts/bundle_costs_migration.sql has not been run. */
const dbError = (error: { message: string } | null | undefined) =>
  /bundle_costs_eur/.test(error?.message ?? "")
    ? "falta a coluna bundle_costs_eur; corre scripts/bundle_costs_migration.sql no editor SQL da Supabase."
    : error?.message ?? "resposta vazia";

export type ProductCostById = Pick<
  Product,
  "id" | "unit_cost_eur" | "default_shipping_eur"
>;



export async function createProduct(
  product: { store_id?: string } & Pick<Product, "name" | "sku" | "shopify_product_id" | "supplier_url" | "unit_cost_eur" | "default_shipping_eur" | "status">,
  image?: Express.Multer.File
): Promise<Product> {

  const store = await resolveStore({ storeId: product.store_id });

  const insertData = {
    ...product,
    store_id: store.id,
    image_url: image?.path ?? null,
  };

  const { data, error } = await supabase
    .from("ec_products")
    .insert(insertData)
    .select()
    .single();

  if (error || !data) {
    throw new Error(`Erro ao criar o produto: ${error?.message ?? "resposta vazia"}`);
  }

  return data as Product;
}


export async function getAllProducts(): Promise<Product[]> {

  const { data, error } = await supabase.from("ec_products").select("*");
  if (error) {
    throw new Error(`Erro ao buscar produtos: ${error.message}`);
  }
  return data as Product[];
}


export async function getProductShopifyId(productId: string): Promise<string | null> {

  const { data, error } = await supabase
    .from("ec_products")
    .select("shopify_product_id")
    .eq("id", productId)
    .single();

    if (error || !data) {
    return null;
  }
  return data.shopify_product_id;
}

export async function getProductById(
  productId: string,
): Promise<ProductCost | null> {

  const { data, error } = await supabase
    .from("ec_products")
    .select("product_id, unit_cost_eur, default_shipping_eur")
    .eq("id", productId)
    .maybeSingle();

  if (error) throw new Error(`Erro ao buscar produto: ${error.message}`);
  return data as ProductCost | null;
}

export async function getProductsByShopifyIds(
  shopifyProductIds: string[],
  storeId: string,
): Promise<ProductOrderMapping[]> {
  const ids = [...new Set(shopifyProductIds.filter(Boolean))];
  if (!ids.length) return [];

  const { data, error } = await supabase
    .from("ec_products")
    .select("id, store_id, shopify_product_id, unit_cost_eur, default_shipping_eur, bundle_costs_eur")
    .eq("store_id", storeId)
    .in("shopify_product_id", ids);

  if (error) throw new Error(`Erro ao buscar produtos: ${dbError(error)}`);
  return (data ?? []) as ProductOrderMapping[];
}

export async function getProductsCostsByIds(
  productIds: string[],
): Promise<ProductCostById[]> {
  const ids = [...new Set(productIds.filter(Boolean))];
  if (!ids.length) return [];

  const { data, error } = await supabase
    .from("ec_products")
    .select("id, unit_cost_eur, default_shipping_eur")
    .in("id", ids);

  if (error) throw new Error(`Erro ao buscar custos dos produtos: ${error.message}`);
  return (data ?? []) as ProductCostById[];
}

export async function getCompetitorsUrls(): Promise<string[]> {
  const { data, error } = await supabase.from("product_research").select("competitor_url");
  if (error) throw new Error(`Erro ao buscar URLs dos concorrentes: ${error.message}`);
  return [...new Set((data ?? []).map(item => item.competitor_url)
    .filter((url): url is string => typeof url === "string" && url.trim().length > 0))];
}

export async function getCoachCandidates(ids: string[]) {
  const {data,error}=await supabase.from("product_research")
    .select("id,name,competitor_url,meta_ads_library_url,ad_started_on,reach_value,market,summary,selection_reason,reach_scope")
    .eq("origin","agent").eq("status","pending_review").in("id",ids);
  if(error)throw Error(`Erro ao ler os produtos selecionados: ${error.message}`);
  if(data?.length!==ids.length)throw Object.assign(Error("Um dos produtos selecionados não existe ou já não está pendente. Atualiza a lista."),{status:409});
  return data;
}

export async function ingestProductResearchCandidates(payload: CandidatePayload, hash: string) {
  const existing = await supabase.from("product_research").select("payload_hash").eq("run_id", payload.runId).limit(1);
  if (existing.error) throw new Error(`Erro ao verificar pesquisa existente: ${existing.error.message}`);
  if (existing.data?.length) {
    if (existing.data[0].payload_hash !== hash) throw Object.assign(new Error("runId já foi usado com conteúdo diferente."), { code: "RUN_ID_CONFLICT" });
    const previous = await supabase.from("product_research").select("id,name,competitor_url").eq("run_id", payload.runId);
    if (previous.error) throw new Error(`Erro ao ler pesquisa existente: ${previous.error.message}`);
    return { runId: payload.runId, receivedCount: payload.products.length, createdCount: previous.data?.length ?? 0, skippedCount: 0, created: previous.data ?? [], skipped: [] };
  }
  const normalized = payload.products.map(item => normalizeUrlForDb(item.competitorUrl));
  const duplicateRows = normalized.length ? await supabase.from("product_research").select("id,normalized_competitor_url,image_url").in("normalized_competitor_url", normalized) : { data: [], error: null };
  if (duplicateRows.error) throw new Error(`Erro ao verificar duplicados: ${duplicateRows.error.message}`);
  const duplicateSet = new Set((duplicateRows.data ?? []).map(row => row.normalized_competitor_url));
  const skipped = payload.products.filter((_, index) => duplicateSet.has(normalized[index])).map(item => ({ url: item.competitorUrl, reason: "duplicate_competitor_url" }));
  // A repeated product is not created again, but if it was saved without an
  // image and now comes with one, only its image is filled in.
  let imagesFilledCount = 0;
  for (const [index, item] of payload.products.entries()) {
    if (!item.imageUrl || !duplicateSet.has(normalized[index])) continue;
    const missing = (duplicateRows.data ?? []).filter(row => row.normalized_competitor_url === normalized[index] && !row.image_url).map(row => row.id);
    if (!missing.length) continue;
    const updated = await supabase.from("product_research").update({ image_url: item.imageUrl }).in("id", missing).is("image_url", null).select("id");
    if (updated.error) throw new Error(`Erro ao preencher a imagem: ${updated.error.message}`);
    imagesFilledCount += updated.data?.length ?? 0;
  }
  const rows = payload.products.map((item: CandidateInput, index) => ({ item, index })).filter(({ index }) => !duplicateSet.has(normalized[index])).map(({ item, index }) => ({
    run_id: payload.runId, payload_hash: hash, researched_at: payload.researchedAt, ad_started_on: item.adStartedOn ? `${item.adStartedOn}T00:00:00.000Z` : null, origin: "agent", status: "pending_review", name: item.name, brand: item.brand, category: item.category,
    product_name: item.name, canonical_product_url: item.competitorUrl, landing_page_url: item.salesPageUrl ?? item.competitorUrl, ad_url: item.metaAdsLibraryUrl ?? item.competitorUrl, ad_active: true, creative_format: "unknown", competitor_url: item.competitorUrl, normalized_competitor_url: normalized[index], advertorial_url: item.advertorialUrl, sales_page_url: item.salesPageUrl, meta_ads_library_url: item.metaAdsLibraryUrl, image_url: item.imageUrl, market: item.market, language: item.language,
    price_amount: item.price?.amount ?? null, price_currency: item.price?.currency ?? null, ad_id: item.reach?.adId ?? "unknown", reach_value: item.reach?.value ?? null, reach_source_url: item.reach?.sourceUrl ?? null, reach_observed_at: item.reach?.observedAt ?? null, reach_period_start: item.reach?.periodStart ?? null, reach_period_end: item.reach?.periodEnd ?? null, reach_scope: item.reach?.scope ?? null, reach_ad_id: item.reach?.adId ?? null,
    summary: item.summary, selection_reason: item.selectionReason, angles: item.angles, evidence: item.evidence,
  }));
  if (!rows.length) return { runId: payload.runId, receivedCount: payload.products.length, createdCount: 0, skippedCount: skipped.length, imagesFilledCount, created: [], skipped };
  const inserted = await supabase.from("product_research").insert(rows).select("id,name,competitor_url");
  if (inserted.error) throw new Error(`Erro ao guardar candidatos: ${inserted.error.message}`);
  return { runId: payload.runId, receivedCount: payload.products.length, createdCount: inserted.data?.length ?? 0, skippedCount: skipped.length, imagesFilledCount, created: inserted.data ?? [], skipped };
}

export async function getProductResearchCandidates(sort: "recent" | "reach_asc" | "reach_desc" = "recent", date?: string) {
  let query = supabase.from("product_research").select("*").eq("origin", "agent").eq("status", "pending_review");
  if (date) {
    const start = new Date(`${date}T00:00:00.000Z`);
    const end = new Date(start.getTime() + 86400000);
    query = query.gte("researched_at", start.toISOString()).lt("researched_at", end.toISOString());
  }
  if (sort === "reach_asc") query = query.order("reach_value", { ascending: true, nullsFirst: false });
  else if (sort === "reach_desc") query = query.order("reach_value", { ascending: false, nullsFirst: false });
  else query = query.order("researched_at", { ascending: false });
  const { data, error } = await query;
  if (error) throw new Error(`Erro ao listar candidatos: ${error.message}`);
  return data ?? [];
}

function normalizeUrlForDb(value: string) {
  const parsed = new URL(value);
  parsed.hash = "";
  for (const key of [...parsed.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|msclkid$)/i.test(key)) parsed.searchParams.delete(key);
  parsed.hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
  parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
  return parsed.href;
}
    

/** Fields the workflow keeps in step with its parameters and brand (ec_products). */
export type WorkflowProductFields = Partial<Pick<Product, "name" | "unit_cost_eur" | "default_shipping_eur" | "bundle_costs_eur" | "image_url">> & { shopify_product_id?: string | null; status?: "active" | "inactive" | "archived" };

/** Insert a product for a workflow into the active store; returns its id. */
export async function insertWorkflowProduct(fields: WorkflowProductFields & { name: string }, selection: StoreSelection = {}): Promise<string> {
  const store = await resolveStore(selection);
  const { data, error } = await supabase.from("ec_products").insert({ ...fields, store_id: store.id }).select("id").single();
  if (error || !data) throw new Error(`Erro ao criar o produto: ${dbError(error)}`);
  return data.id as string;
}

export async function updateWorkflowProduct(id: string, fields: WorkflowProductFields, selection: StoreSelection = {}): Promise<void> {
  // Only an explicit choice can move a product. Composite foreign keys protect products
  // that already have campaigns/orders: a conflicting update fails without changing data.
  if (selection.storeId) await assertProductStoreChange(id, selection.storeId);
  const payload = { ...fields, ...(selection.storeId ? { store_id: (await resolveStore(selection)).id } : {}) };
  const { error } = await supabase.from("ec_products").update({ ...payload, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(`Erro ao atualizar o produto: ${dbError(error)}`);
}
