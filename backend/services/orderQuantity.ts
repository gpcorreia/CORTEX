type LineItemQuantity = {
  quantity: number;
  sku: string | null;
  variantTitle?: string | null;
};

/** Shopify quantity counts bundles; the variant or a legacy SKU gives units per bundle. */
export function physicalOrderQuantity(item: LineItemQuantity): number | null {
  if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) return null;
  const variant = item.variantTitle?.match(/^\s*(\d+)\s*[x×](?=\s|$)/i);
  // Only an explicit quantity prefix is meaningful. Numeric supplier SKUs are identifiers.
  const legacySku = item.sku?.match(/^([1-9]\d*)_/);
  const units = Number(variant?.[1] ?? legacySku?.[1] ?? 1);
  const quantity = units * item.quantity;
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
}

/** Costs saved with an order. A product with the bundle table uses the bundle's total (product +
 *  shipping): shipping 0 and unit cost = total ÷ units, so the database's own sum (quantity × unit
 *  cost + shipping) gives that total. Null when the table lacks the bundle: the order must wait,
 *  because its costs are never rewritten. Products without the table: unit cost and shipping. */
export function orderCosts(
  item: LineItemQuantity,
  product: {
    unit_cost_eur: number | string;
    default_shipping_eur: number | string;
    bundle_costs_eur?: { quantity: number; cost_eur: number }[] | null;
  },
) {
  if (!product.bundle_costs_eur?.length)
    return { unit_cost_eur: Number(product.unit_cost_eur), shipping_cost_eur: Number(product.default_shipping_eur) };
  const units = physicalOrderQuantity({ ...item, quantity: 1 });
  const total = product.bundle_costs_eur.find((b) => b.quantity === units)?.cost_eur;
  if (!units || !total) return null;
  return { unit_cost_eur: Math.round((total / units) * 10000) / 10000, shipping_cost_eur: 0 };
}
