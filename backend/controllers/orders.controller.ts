import { mkdir } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { workspaceRoot } from "../config.js";
import { atomicWrite } from "../services/atomicWrite.js";
import { listStores, selectStore, shopifyCountryForStore } from "../repositories/store.repository.js";
import type { Request, Response } from "express";
import { readShopifyOrders } from "../services/orders.services.js";
import { getCampaignsForOrderAssignment } from "../repositories/campaign.repository.js";
import { assignCampaignsToOrders } from "../services/campaign.services.js";
import { getAllInfoDashboardFromDatabase } from "../repositories/orders.repository.js";
import { importOrdersWithStats } from "../services/orderImport.js";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

function queryValue(value: unknown) {
  return typeof value === "string" ? value : "";
}



export async function getOrdersfromShopify(req: Request, res: Response) {
    
  const from = queryValue(req.query.from);
  const to = queryValue(req.query.to);
  const after = queryValue(req.query.after) || null;

  if (!isoDate.test(from) || !isoDate.test(to) || from > to) {
    res.status(400).json({
      error: "Indica from e to no formato YYYY-MM-DD, com from anterior ou igual a to.",
    });
    return;
  }

  const stores = await listStores();
  const store = selectStore(stores, { storeId: queryValue(req.query.storeId) || undefined });
  const country = shopifyCountryForStore(store, stores);
  const orders = await readShopifyOrders(from, to, after, { id: store.id, currency: store.currency, country });
  const campaigns = await getCampaignsForOrderAssignment();
  const assignedOrders = assignCampaignsToOrders(orders.ShopifyOrders, campaigns);

  const currencyAudit = assignedOrders.filter(order => order.notes).map(order => ({
    storeId: order.store_id, shopifyOrderId: order.shopify_order_id,
    revenueEur: order.revenue_eur, conversion: order.notes,
  }));
  if (currencyAudit.length) {
    const directory = path.join(workspaceRoot, "data/order-imports", store.id);
    await mkdir(directory, { recursive: true });
    await atomicWrite(path.join(directory, `${Date.now()}-${randomUUID()}.json`), JSON.stringify({
      stage: "mapped-before-import", from, to, orders: currencyAudit,
    }, null, 2));
  }
  // The live ec_orders schema has no notes column. FX provenance stays in the local audit.
  const canonicalOrders = assignedOrders.map(({ notes: _notes, ...order }) => order);
  const { inserted, refreshed, missingDailyStats } = await importOrdersWithStats(canonicalOrders);

  res.json({
    store: { id: store.id, name: store.name, currency: store.currency },
    from, to, pageInfo: orders.pageInfo, ShopifyOrders: assignedOrders,
    importedCount: inserted.length,
    skippedCount: assignedOrders.length - inserted.length,
    // Saved with zero cost (nothing filled in for that quantity): the profit would look too high.
    withoutCost: inserted.filter((o) => !Number(o.unit_cost_eur) && !Number(o.shipping_cost_eur)).map((o) => o.order_number),
    // Not saved: the product's bundle table has no cost for that quantity. Import again once filled in.
    missingCost: orders.missingCost,
    missingProducts: orders.missingProducts,
    dailyStatsRefreshed: refreshed,
    missingDailyStats,
  });
}


export async function getAllOrders(req: Request, res: Response) {
  
  try {
    const allOrders = await getAllInfoDashboardFromDatabase();

    const totalRevenyue = allOrders.reduce((total, order) => total + (order.total_price || 0), 0);
    const totalOrders = allOrders.length;
    const totalCostofGoodsSold = allOrders.reduce((total, order) => total + (order.cogs_eur || 0), 0);


    res.json({ orders: allOrders });
  } catch (error) {
    res.status(500).json({ error: "Erro ao buscar pedidos." });
  }
}










