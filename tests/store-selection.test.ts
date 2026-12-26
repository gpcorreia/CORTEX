import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { selectStore, shopifyCountryForStore, assertProductStoreChange, type Store } from "../backend/repositories/store.repository.js";
import { validateInputs, brandInputs } from "../backend/services/inputs.js";
import { mappingShopifyOrders } from "../backend/services/orders.services.js";

const old: Store = { id: "072bc64e-6ca3-503a-a063-acd5ca81cc3a", name: "Historical", currency: "EUR", platform: "manual", shop_domain: null, status: "active" };
const norway: Store = { ...old, id: "12345678-1234-4234-8234-123456789012", name: "Norway", currency: "NOK", platform: "shopify", shop_domain: "ut3u81-dc.myshopify.com" };
test("new workflows resolve stores uniquely by currency; imports with multiple stores require a choice", () => {
  assert.equal(selectStore([old, norway], { currency: "NOK" }).id, norway.id);
  assert.equal(selectStore([norway, old], { currency: "EUR" }).id, old.id);
  assert.throws(() => selectStore([old, norway]), /Seleciona a loja/);
  assert.throws(() => selectStore([old, norway], { storeId: old.id, currency: "NOK" }), /usa EUR/);
  assert.throws(() => selectStore([old, { ...norway, currency: "EUR" }], { currency: "EUR" }), /Seleciona/);
  assert.throws(() => selectStore([{ ...norway, status: "inactive" }], { storeId: norway.id }), /inativa/);
});
test("a store selection is retained without invalidating approved branding", () => {
  const base = { competitors: [{ salesPageUrl: "https://example.test/p" }], createBrand: false, locale: "nb-NO", currency: "NOK" };
  assert.equal(validateInputs({ ...base, storeId: norway.id }).storeId, norway.id);
  assert.throws(() => validateInputs({ ...base, storeId: "not-an-id" }), /loja válida/);
  assert.deepEqual(brandInputs(validateInputs(base)), brandInputs(validateInputs({ ...base, storeId: norway.id })));
});
test("the Shopify connection follows the selected store domain, without falling back to another store", () => {
  const before = process.env.SHOPIFY_SHOP_DOMAIN_NO;
  process.env.SHOPIFY_SHOP_DOMAIN_NO = norway.shop_domain!;
  try {
    assert.equal(shopifyCountryForStore(norway, [old, norway]), "NO");
    assert.throws(() => shopifyCountryForStore({ ...norway, shop_domain: "unknown.myshopify.com" }, [old, norway]), /Configura a ligação/);
  } finally { if (before === undefined) delete process.env.SHOPIFY_SHOP_DOMAIN_NO; else process.env.SHOPIFY_SHOP_DOMAIN_NO = before; }
});
test("products with existing orders or campaigns cannot be moved to another store", async () => {
  let writes = 0;
  const database = createClient("https://stores.example.test", "test-key", { global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    if (init?.method !== "GET" && init?.method !== "HEAD") writes++;
    if (url.pathname.endsWith("ec_products")) return Response.json({ store_id: old.id });
    return new Response(null, { headers: { "content-range": url.pathname.endsWith("ec_orders") ? "0-0/1" : "*/0" } });
  } } });
  await assert.rejects(assertProductStoreChange("product", norway.id, database), /já tem orders ou campanhas/);
  assert.equal(writes, 0);
});
test("order mapping scopes identical Shopify IDs to the selected store and rejects cross-store results", async () => {
  const product = { id: "product-no", store_id: norway.id, shopify_product_id: "77", unit_cost_eur: 4, default_shipping_eur: 1 };
  const order = { id: "gid://shopify/Order/55", name: "NO55", createdAt: "2026-12-24T10:00:00Z", customer: null, cancelledAt: null, displayFinancialStatus: "PAID", currentTotalPriceSet: { shopMoney: { amount: "100", currencyCode: "NOK" } }, totalRefundedSet: { shopMoney: { amount: "0", currencyCode: "NOK" } }, lineItems: { nodes: [{ title: "Product", quantity: 1, sku: "1_Product", product: { id: "gid://shopify/Product/77" } }], pageInfo: { hasNextPage: false } } };
  const dependencies = { products: async (_ids: string[], storeId: string) => { assert.equal(storeId, norway.id); return [product]; }, revenue: async () => ({ revenue_eur: 9.5 }) };
  const result = await mappingShopifyOrders([order], norway.id, [], dependencies);
  assert.equal(result[0].store_id, norway.id); assert.equal(result[0].revenue_eur, 9.5);
  await assert.rejects(mappingShopifyOrders([order], old.id, [], { ...dependencies, products: async () => [product] }), /outra loja/);
});
