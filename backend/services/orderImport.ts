import { supabase } from "../configs/supabase.js";
import { insertOrders } from "../repositories/orders.repository.js";
import { calculateDailyMetrics } from "./campaign.services.js";

type ImportedOrder = { store_id: string; shopify_order_id: string };
type CampaignDay = { campaignId: string; date: string };

/** Refresh stored daily snapshots from canonical orders, keeping recorded ad spend. */
export async function refreshImportedOrderStats(orders: ImportedOrder[], database = supabase) {
  const byStore = new Map<string, Set<string>>();
  for (const order of orders) {
    const ids = byStore.get(order.store_id) ?? new Set<string>();
    ids.add(order.shopify_order_id);
    byStore.set(order.store_id, ids);
  }
  const affected = new Map<string, CampaignDay>();
  for (const [store, ids] of byStore) {
    // Existing orders may have manually assigned campaigns or dates. The
    // database, rather than a new Shopify mapping, determines what to refresh.
    const { data, error } = await database.from("ec_orders")
      .select("campaign_id, ordered_at").eq("store_id", store).in("shopify_order_id", [...ids]);
    if (error) throw Error(`Erro ao localizar estatísticas das encomendas: ${error.message}`);
    for (const order of data ?? []) {
      if (!order.campaign_id) continue;
      const date = new Date(order.ordered_at).toISOString().slice(0, 10);
      affected.set(`${order.campaign_id}/${date}`, { campaignId: order.campaign_id, date });
    }
  }
  let refreshed = 0;
  const missingDailyStats: CampaignDay[] = [];
  for (const day of affected.values()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const stored = await database.from("ec_campaign_daily_stats").select("*")
        .eq("campaign_id", day.campaignId).eq("date", day.date).maybeSingle();
      if (stored.error) throw Error(`Erro ao ler o Daily Status: ${stored.error.message}`);
      if (!stored.data) {
        // A missing spend record is unknown spend, not a confirmed zero.
        missingDailyStats.push(day);
        break;
      }
      const end = new Date(`${day.date}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      const actual = await database.from("ec_orders").select("*")
        .eq("campaign_id", day.campaignId).gte("ordered_at", `${day.date}T00:00:00Z`).lt("ordered_at", end.toISOString());
      if (actual.error) throw Error(`Erro ao recalcular as encomendas do dia: ${actual.error.message}`);
      const metrics = await calculateDailyMetrics(actual.data ?? [], Number(stored.data.ad_spend_eur));
      const fields = {
        revenue_eur: metrics.revenue_eur,
        cogs_eur: metrics.cogs_eur,
        profit_eur: metrics.profit_eur,
        roas: metrics.roas,
        total_orders: metrics.totalOrders,
      };
      if (Object.entries(fields).every(([key, value]) => value === null
        ? stored.data[key] === null : Number(stored.data[key]) === value)) break;
      let update = database.from("ec_campaign_daily_stats")
        .update({ ...fields, updated_at: new Date().toISOString() })
        .eq("id", stored.data.id).eq("ad_spend_eur", stored.data.ad_spend_eur);
      if (stored.data.updated_at) update = update.eq("updated_at", stored.data.updated_at);
      const updated = await update.select("id");
      if (updated.error) throw Error(`Erro ao atualizar o Daily Status: ${updated.error.message}`);
      if (updated.data?.length) {
        // The existing database trigger recomputes campaign totals from all
        // Daily Stats, so historical revenue and spend are never incremented twice.
        refreshed++;
        break;
      }
      if (attempt === 1) throw Error("O gasto de publicidade mudou durante a importação. Repete a importação para atualizar os totais.");
    }
  }
  return { refreshed, missingDailyStats };
}

export async function importOrdersWithStats(orders: any[], database = supabase) {
  const inserted = await insertOrders(orders, database);
  // Include duplicates too: retrying after an interrupted stats update must
  // repair snapshots even when the orders were already saved successfully.
  const stats = await refreshImportedOrderStats(orders, database);
  return { inserted, ...stats };
}
