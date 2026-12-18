import assert from "node:assert/strict";
import test from "node:test";
import { assignCampaignsToOrders } from "../backend/services/campaign.services.js";
import type { CampaignForOrderAssignment } from "../backend/repositories/campaign.repository.js";
import type { MappedShopifyOrder } from "../backend/services/orders.services.js";

const campaigns: CampaignForOrderAssignment[] = [
  {
    id: "amplora-campaign",
    productId: "amplora-product",
    status: "active",
    started_on: "2026-11-11",
    ended_on: null,
  },
  {
    id: "soepia-campaign",
    productId: "soepia-product",
    status: "completed",
    started_on: "2026-11-05",
    ended_on: "2026-11-10",
  },
];

function order(
  number: string,
  productId: string,
  time: string,
): MappedShopifyOrder {
  return {
    store_id: "store",
    product_id: productId,
    campaign_id: null,
    consumer_id: "customer",
    shopify_order_id: number,
    order_number: number,
    ordered_at: time,
    quantity: 1,
    revenue_eur: 10,
    unit_cost_eur: 1,
    shipping_cost_eur: 1,
  };
}

test("a sale from a completed campaign is not mistaken for Express Priority", () => {
  const result = assignCampaignsToOrders(
    [
      order("#1043", "amplora-product", "2026-11-11T14:15:35Z"),
      order("#1044", "soepia-product", "2026-11-11T14:17:09Z"),
    ],
    campaigns,
  );

  assert.equal(result[0].campaign_id, "amplora-campaign");
  assert.equal(result[1].campaign_id, null);
});

test("a separate shipping product can inherit the nearby main order campaign", () => {
  const result = assignCampaignsToOrders(
    [
      order("#1040", "amplora-product", "2026-11-11T08:35:49Z"),
      order("#1041", "express-product", "2026-11-11T08:40:50Z"),
    ],
    campaigns,
  );

  assert.equal(result[0].campaign_id, "amplora-campaign");
  assert.equal(result[1].campaign_id, "amplora-campaign");
});
