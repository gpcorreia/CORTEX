import { supabase } from "../configs/supabase.js";
import { env } from "../configs/env.js";

export interface Store {
  id: string;
  name: string;
  platform: string;
  shop_domain: string | null;
  currency: string;
  status: string;
}
export interface StoreSelection { storeId?: string; currency?: string }
const fail = (message: string) => Object.assign(new Error(message), { status: 400 });

/** No first-active-store fallback: two stores must never be selected by row order. */
export function selectStore(stores: Store[], selection: StoreSelection = {}) {
  const active = stores.filter(s => s.status === "active");
  const candidates = selection.storeId ? active.filter(s => s.id === selection.storeId)
    : active.filter(s => !selection.currency || s.currency === selection.currency);
  if (candidates.length !== 1) throw fail(selection.storeId
    ? "A loja escolhida não existe ou está inativa."
    : "Seleciona a loja; não existe uma única loja ativa para esta moeda.");
  const store = candidates[0];
  if (selection.currency && selection.currency !== store.currency)
    throw fail(`A loja ${store.name} usa ${store.currency}; os parâmetros estão em ${selection.currency}.`);
  return store;
}
export async function listStores(database = supabase): Promise<Store[]> {
  const { data, error } = await database.from("ec_stores")
    .select("id,name,platform,shop_domain,currency,status").order("name");
  if (error) throw Error(`Erro ao obter lojas: ${error.message}`);
  return (data ?? []) as Store[];
}
export async function resolveStore(selection: StoreSelection = {}, database = supabase) {
  return selectStore(await listStores(database), selection);
}

/** Match the selected database store to a configured Shopify connection, never just a currency. */
export function shopifyCountryForStore(store: Store, stores: Store[]) {
  const domain = store.shop_domain?.toLowerCase();
  if (domain && domain === env.shopifyDomain.toLowerCase()) return "";
  for (const country of ["NO", "NL", "BE", "DE", "FR", "SE", "DK", "FI", "GB", "US", "PT", "ES", "IT", "PL", "AU", "CA", "CH"])
    if (domain && domain === env.shopifyMarket(country).domain.toLowerCase()) return country;
  // The original historical row predates store domains. Preserve its existing connection.
  const legacy = stores.filter(s => s.status === "active" && !s.shop_domain && s.platform === "manual");
  if (!domain && legacy.length === 1 && legacy[0].id === store.id && env.shopifyDomain) return "";
  throw fail(`Configura a ligação Shopify da loja ${store.name} (${store.shop_domain ?? "sem domínio"}).`);
}

export async function assertProductStoreChange(productId: string, storeId: string, database = supabase) {
  const current = await database.from("ec_products").select("store_id").eq("id", productId).single();
  if (current.error) throw Error(`Erro ao obter a loja do produto: ${current.error.message}`);
  if (current.data.store_id === storeId) return;
  const results = await Promise.all(["ec_orders", "ec_campaigns"].map(table =>
    database.from(table).select("id", { count: "exact", head: true }).eq("product_id", productId)));
  for (const result of results) {
    if (result.error) throw Error(result.error.message);
    if (result.count) throw fail("Este produto já tem orders ou campanhas. Cria o produto na nova loja; o histórico não é transferido.");
  }
}
