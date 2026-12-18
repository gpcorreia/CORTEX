import assert from "node:assert/strict";
import test from "node:test";
import { physicalOrderQuantity } from "../backend/services/orderQuantity.js";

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
