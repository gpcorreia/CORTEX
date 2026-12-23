import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { insertOrders } from "../backend/repositories/orders.repository.js";

type Row = Record<string, unknown>;
function database(initial: Row[] = []) {
  const rows = new Map(initial.map(row => [JSON.stringify([row.store_id, row.shopify_order_id]), { ...row }]));
  let requests = 0;
  const client = createClient("https://orders.example.test", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      requests++;
      const url = new URL(String(input));
      assert.equal(url.origin, "https://orders.example.test");
      assert.equal(url.pathname, "/rest/v1/ec_orders");
      const batch = JSON.parse(String(init?.body)) as Row[];
      const ignore = new Headers(init?.headers).get("Prefer")?.includes("resolution=ignore-duplicates")
        && url.searchParams.get("on_conflict") === "store_id,shopify_order_id";
      // Simulate the atomic unique constraint, including duplicates in a page.
      const staged = new Map(rows);
      const inserted: Row[] = [];
      for (const row of batch) {
        const key = JSON.stringify([row.store_id, row.shopify_order_id]);
        if (staged.has(key)) {
          if (ignore) continue;
          return Response.json({ code: "23505", message: "duplicate key value violates unique constraint" }, { status: 409 });
        }
        staged.set(key, { ...row });
        inserted.push(row);
      }
      rows.clear();
      for (const [key, row] of staged) rows.set(key, row);
      return Response.json(inserted, { status: 201 });
    } },
  });
  return { client, rows, requests: () => requests };
}

test("an overlapping import saves new orders and preserves existing manual data", async () => {
  const existing = { store_id: "store-a", shopify_order_id: "1130", campaign_id: "manual-campaign", unit_cost_eur: 12, shipping_cost_eur: 7 };
  const db = database([existing]);
  const fresh = [
    { store_id: "store-a", shopify_order_id: "1131", quantity: 3, revenue_eur: 49.95 },
    { store_id: "store-a", shopify_order_id: "1132", quantity: 1, revenue_eur: 29.95 },
  ];
  const batch = [{ ...existing, campaign_id: null, unit_cost_eur: 1 }, ...fresh, fresh[0]];
  assert.deepEqual(await insertOrders(batch, db.client), fresh);
  assert.deepEqual([...db.rows.values()], [existing, ...fresh]);
  assert.deepEqual(await insertOrders(batch, db.client), []);
  assert.deepEqual([...db.rows.values()], [existing, ...fresh]);
});

test("Shopify order identity includes the store", async () => {
  const db = database([{ store_id: "store-a", shopify_order_id: "123" }]);
  const order = { store_id: "store-b", shopify_order_id: "123" };
  assert.deepEqual(await insertOrders([order], db.client), [order]);
  assert.equal(db.rows.size, 2);
});

test("empty pages do not issue a database write", async () => {
  const db = database();
  assert.deepEqual(await insertOrders([], db.client), []);
  assert.equal(db.requests(), 0);
});

test("unrelated database failures are not hidden as duplicate orders", async () => {
  const client = createClient("https://orders.example.test", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async () => Response.json({ code: "23503", message: "campaign foreign key violation" }, { status: 409 }) },
  });
  await assert.rejects(insertOrders([{ store_id: "s", shopify_order_id: "1" }], client), /campaign foreign key violation/);
});
