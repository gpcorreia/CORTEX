import assert from "node:assert/strict";
import test from "node:test";
import { orderCosts, physicalOrderQuantity } from "../backend/services/orderQuantity.js";
import { mainLineItem } from "../backend/services/orders.services.js";

test("reads bundle units from variants, including multiple purchased bundles", () => {
  assert.equal(physicalOrderQuantity({ quantity: 1, sku: null, variantTitle: "3x Veloma™ Soap" }), 3);
  assert.equal(physicalOrderQuantity({ quantity: 2, sku: null, variantTitle: "3x Veloma™ Soap" }), 6);
  assert.equal(physicalOrderQuantity({ quantity: 1, sku: "6202166551854-V2", variantTitle: "1x Veloma™ Soap" }), 1);
});

test("supports legacy quantity SKUs without interpreting numeric supplier IDs as units", () => {
  assert.equal(physicalOrderQuantity({ quantity: 2, sku: "3_PRODUCT" }), 6);
  assert.equal(physicalOrderQuantity({ quantity: 1, sku: "6202166551854" }), 1);
  assert.equal(physicalOrderQuantity({ quantity: 1, sku: "2_OLD", variantTitle: "3x New bundle" }), 3);
});

test("a shipping service without SKU uses Shopify quantity and invalid quantities stay unresolved", () => {
  assert.equal(physicalOrderQuantity({ quantity: 1, sku: null }), 1);
  assert.equal(physicalOrderQuantity({ quantity: 0, sku: null }), null);
  assert.equal(physicalOrderQuantity({ quantity: 1, sku: null, variantTitle: "0x invalid" }), null);
});

test("an order costs its bundle's total; without the table, unit cost and shipping", () => {
  const old = { unit_cost_eur: "0.9000", default_shipping_eur: 5.54 };
  const table = (...rows: [number, number][]) => ({ ...old, bundle_costs_eur: rows.map(([quantity, cost_eur]) => ({ quantity, cost_eur })) });
  const cogs = (item: Parameters<typeof orderCosts>[0], product: Parameters<typeof orderCosts>[1]) => {
    const c = orderCosts(item, product)!;
    return Math.round((physicalOrderQuantity(item)! * c.unit_cost_eur + c.shipping_cost_eur) * 100) / 100;
  };
  const product = table([2, 7.34], [4, 9.1]);
  assert.deepEqual(orderCosts({ quantity: 1, sku: "2_Dentiva" }, product), { unit_cost_eur: 3.67, shipping_cost_eur: 0 });
  assert.equal(cogs({ quantity: 2, sku: "2_Dentiva" }, product), 14.68); // two packs of 2, not one of 4
  assert.equal(orderCosts({ quantity: 1, sku: "6_Dentiva" }, product), null); // waits for its cost
  assert.equal(cogs({ quantity: 1, sku: "6_Dentiva" }, { ...old, bundle_costs_eur: null }), 10.94);
  for (const units of [1, 3, 5, 6, 7, 11, 12]) assert.equal(cogs({ quantity: 1, sku: `${units}_X` }, table([units, 7.34])), 7.34);
});

test("the order's product is found when Shopify lists Express Priority Shipping first", () => {
  const express = { title: "Express Priority Shipping", sku: null }, product = { title: "Rollora", sku: "3_Rollora" };
  assert.equal(mainLineItem([express, product]), product);
  assert.equal(mainLineItem([product, express]), product);
  assert.equal(mainLineItem([express]), express);
  assert.equal(mainLineItem([]), undefined);
});
