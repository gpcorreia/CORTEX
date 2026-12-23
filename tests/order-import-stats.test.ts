import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { importOrdersWithStats } from "../backend/services/orderImport.js";

type Row = Record<string, any>;
const row = (id: string, extra: Row = {}): Row => ({
  id, store_id: "store", shopify_order_id: id, campaign_id: "campaign",
  ordered_at: "2026-12-20T12:00:00Z", quantity: 1, revenue_eur: 20,
  unit_cost_eur: 5, shipping_cost_eur: 1, ...extra,
});
const fresh = [row("1131", { quantity: 3, revenue_eur: 49.95, unit_cost_eur: 1.25, shipping_cost_eur: 6.7 }),
  row("1132", { revenue_eur: 29.95, unit_cost_eur: 1.25, shipping_cost_eur: 6.7 })];
function db(options: { orders?: Row[]; daily?: Row[]; beforePatch?: (rows: Row[], patch: Row, count: number) => boolean } = {}) {
  const orders = structuredClone(options.orders ?? [row("old", { quantity: 2 })]);
  const daily = structuredClone(options.daily ?? [{ id: "daily", campaign_id: "campaign", date: "2026-12-20", ad_spend_eur: 128.84,
    revenue_eur: 20, cogs_eur: 11, profit_eur: -119.84, total_orders: 1, roas: 0.16, notes: "manual spend", updated_at: "2026-12-21T00:00:00Z" }]);
  let requests = 0, patches = 0;
  const client = createClient("https://stats.example.test", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      requests++;
      const url = new URL(String(input));
      assert.equal(url.origin, "https://stats.example.test");
      const rows = url.pathname.endsWith("/ec_orders") ? orders : daily;
      const matches = (r: Row) => [...url.searchParams].every(([key, filter]) => {
        if (["select", "on_conflict"].includes(key)) return true;
        if (filter.startsWith("eq.")) return String(r[key]) === filter.slice(3);
        if (filter.startsWith("in.(")) return filter.slice(4, -1).split(",").map(v => v.replace(/^"|"$/g, "")).includes(String(r[key]));
        if (filter.startsWith("gte.")) return new Date(r[key]).getTime() >= new Date(filter.slice(4)).getTime();
        if (filter.startsWith("lt.")) return new Date(r[key]).getTime() < new Date(filter.slice(3)).getTime();
        throw Error("Unexpected filter " + key + ": " + filter);
      });
      if (init?.method === "POST") {
        assert.equal(rows, orders);
        const inserted = [];
        for (const r of JSON.parse(String(init.body))) {
          if (orders.some(o => o.store_id === r.store_id && o.shopify_order_id === r.shopify_order_id)) continue;
          orders.push({ ...r }); inserted.push(r);
        }
        return Response.json(inserted, { status: 201 });
      }
      if (init?.method === "PATCH") {
        patches++;
        assert.equal(rows, daily);
        const patch = JSON.parse(String(init.body));
        assert.equal("ad_spend_eur" in patch, false);
        if (options.beforePatch?.(daily, patch, patches)) return Response.json({ message: "stats unavailable" }, { status: 409 });
        const selected = rows.filter(matches);
        for (const r of selected) Object.assign(r, patch);
        return Response.json(selected);
      }
      return Response.json(rows.filter(matches));
    } },
  });
  return { client, orders, daily, requests: () => requests, patches: () => patches };
}

test("import refreshes the whole day from stored order costs, retaining ad spend and other dates", async () => {
  const database = db();
  const other = { ...database.daily[0], id: "history", date: "2026-12-19", revenue_eur: 999 };
  database.daily.push(structuredClone(other));
  const result = await importOrdersWithStats(fresh, database.client);
  assert.equal(result.inserted.length, 2);
  assert.equal(result.refreshed, 1);
  assert.deepEqual(result.missingDailyStats, []);
  const day = database.daily[0];
  assert.equal(day.revenue_eur, 99.9);
  assert.equal(day.cogs_eur, 29.4);
  assert.equal(day.profit_eur, -58.34);
  assert.equal(day.total_orders, 3);
  assert.equal(day.roas, 0.78);
  assert.equal(day.ad_spend_eur, 128.84);
  assert.equal(day.notes, "manual spend");
  assert.deepEqual(database.daily[1], other);
  const snapshot = structuredClone(database.daily);
  const again = await importOrdersWithStats(fresh, database.client);
  assert.equal(again.inserted.length, 0);
  assert.equal(again.refreshed, 0);
  assert.deepEqual(database.daily, snapshot);
});

test("retry after stats failure repairs the day even when both orders are already present", async () => {
  const database = db({ beforePatch: (_rows, _patch, count) => count === 1 });
  await assert.rejects(importOrdersWithStats(fresh, database.client), /stats unavailable/);
  assert.equal(database.orders.length, 3);
  assert.equal(database.daily[0].revenue_eur, 20);
  const retried = await importOrdersWithStats(fresh, database.client);
  assert.equal(retried.inserted.length, 0);
  assert.equal(retried.refreshed, 1);
  assert.equal(database.daily[0].profit_eur, -58.34);
});

test("canonical campaign and costs win over a changed Shopify mapping on reimport", async () => {
  const database = db({ orders: [row("1131", { campaign_id: "campaign", revenue_eur: 17, unit_cost_eur: 2, shipping_cost_eur: 3 })] });
  const result = await importOrdersWithStats([row("1131", { campaign_id: "other", revenue_eur: 100, unit_cost_eur: 99 })], database.client);
  assert.equal(result.inserted.length, 0);
  assert.equal(database.daily[0].revenue_eur, 17);
  assert.equal(database.daily[0].cogs_eur, 5);
  assert.equal(database.orders[0].campaign_id, "campaign");
});

test("an unclosed day does not fabricate zero ad spend or a daily snapshot", async () => {
  const database = db({ daily: [] });
  const result = await importOrdersWithStats(fresh, database.client);
  assert.deepEqual(result.missingDailyStats, [{ campaignId: "campaign", date: "2026-12-20" }]);
  assert.equal(database.daily.length, 0);
});

test("a concurrent spend edit is preserved and metrics use the new amount", async () => {
  const database = db({ beforePatch: (rows, _patch, count) => {
    if (count === 1) Object.assign(rows[0], { ad_spend_eur: 150, updated_at: "2026-12-22T01:00:00Z" });
    return false;
  } });
  await importOrdersWithStats(fresh, database.client);
  assert.equal(database.patches(), 2);
  assert.equal(database.daily[0].ad_spend_eur, 150);
  assert.equal(database.daily[0].profit_eur, -79.5);
});

test("an empty import does not contact the database", async () => {
  const database = db();
  assert.deepEqual(await importOrdersWithStats([], database.client), { inserted: [], refreshed: 0, missingDailyStats: [] });
  assert.equal(database.requests(), 0);
});
