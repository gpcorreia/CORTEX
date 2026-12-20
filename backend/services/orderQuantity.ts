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
