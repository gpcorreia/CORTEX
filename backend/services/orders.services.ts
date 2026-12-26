import { orderRevenueInEur } from "./orderCurrency.js";
import { shopifyQuery } from "../configs/shopify.js";
import { orderCosts, physicalOrderQuantity } from "./orderQuantity.js";
import {
  getProductsByShopifyIds,
  type ProductOrderMapping,
} from "../repositories/product.repository.js";

type ShopifyLineItem = {
  title?: string | null;
  quantity: number;
  sku: string | null;
  variantTitle?: string | null;
  product: { id: string } | null;
};

type ShopifyOrder = {
  id: string;
  name: string;
  createdAt: string;
  customer: { id: string } | null;
  cancelledAt: string | null;
  displayFinancialStatus: string;
  currentTotalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
  totalRefundedSet: { shopMoney: { amount: string; currencyCode: string } };
  lineItems: { nodes: ShopifyLineItem[]; pageInfo: { hasNextPage: boolean } };
};

/** The product of an order: the first line that is not the shipping service (alone in the order, it counts). */
export function mainLineItem<T extends { title?: string | null }>(items: T[]): T | undefined {
  return items.find((item) => !/\bpriority shipping\b/i.test(item.title ?? "")) ?? items[0];
}

export type MappedShopifyOrder = {
  store_id: string;
  product_id: string;
  campaign_id: null;
  consumer_id: string | null;
  shopify_order_id: string;
  order_number: string;
  ordered_at: string;
  quantity: number | null;
  revenue_eur: number;
  unit_cost_eur: number;
  shipping_cost_eur: number;
  notes?: string;
};

const shopifyProductId = (gid: string) => gid.split("/").at(-1) ?? gid;

function productFor(
  item: ShopifyLineItem,
  products: Map<string, ProductOrderMapping>,
) {
  const id = item.product?.id;
  return id ? products.get(shopifyProductId(id)) : undefined;
}

/** `missingCost`: orders held back because the product's bundle table has no cost for them. */
export async function mappingShopifyOrders(orders: ShopifyOrder[], storeId: string, missingCost: string[] = [],
  dependencies = { products: getProductsByShopifyIds, revenue: orderRevenueInEur }, missingProducts: string[] = []): Promise<MappedShopifyOrder[]> {
  const productIds = orders.flatMap((order) =>
    order.lineItems.nodes.flatMap((item) => item.product ? [item.product.id, shopifyProductId(item.product.id)] : []),
  );
  const products = await dependencies.products(productIds, storeId);
  if (products.some(product => product.store_id !== storeId)) throw Error("Produto de outra loja recebido na importação.");
  const byShopifyId = new Map(products.map((product) => [shopifyProductId(product.shopify_product_id), product]));

  const mapOrder = async (order: ShopifyOrder): Promise<MappedShopifyOrder[]> => {
    // Store one local order per Shopify order: its physical product. Shopify's
    // order total already includes Express Priority when it was purchased in the
    // same checkout, and may list it first (#LOV1148, 2026-12-24).
    const item = mainLineItem(order.lineItems.nodes);
    if (!item) return [];
    const product = productFor(item, byShopifyId);
    if (!product) { missingProducts.push(order.name); return []; }

    const quantity = physicalOrderQuantity(item);
    const costs = orderCosts(item, product);
    if (!costs) {
      missingCost.push(order.name);
      return [];
    }

    return [{
      store_id: product.store_id,
      product_id: product.id,
      campaign_id: null,
      consumer_id: order.customer ? shopifyProductId(order.customer.id) : null,
      shopify_order_id: shopifyProductId(order.id),
      order_number: order.name,
      ordered_at: order.createdAt,
      quantity,
      ...await dependencies.revenue(order.currentTotalPriceSet.shopMoney.amount, order.currentTotalPriceSet.shopMoney.currencyCode, order.createdAt.slice(0, 10)),
      ...costs,
    }];
  };
  const mapped: MappedShopifyOrder[] = [];
  // One cached historical FX lookup per day, rather than a burst of one request per order.
  for (const order of orders) mapped.push(...await mapOrder(order));
  return mapped;
}

export async function readShopifyOrders(
  from: string,
  to: string,
  after: string | null,
  store: { id: string; country: string; currency: string },
) {
  const shopifyOrders = await shopifyQuery<{
    orders: {
      nodes: ShopifyOrder[];
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
    };
  }>(
    `query Orders($filter: String!, $after: String) {
      orders(first: 50, after: $after, sortKey: CREATED_AT, query: $filter) {
        nodes { id name createdAt customer { id } cancelledAt displayFinancialStatus
          currentTotalPriceSet { shopMoney { amount currencyCode } }
          totalRefundedSet { shopMoney { amount currencyCode } }
          lineItems(first: 100) { nodes { title quantity sku variantTitle product { id } } pageInfo { hasNextPage } }
        }
        pageInfo { hasNextPage endCursor }
      }
    }`,
    { filter: `created_at:>=${from} created_at:<=${to}`, after },
    fetch, store.country,
  );
  
  if (shopifyOrders.orders.nodes.some(order => order.currentTotalPriceSet.shopMoney.currencyCode !== store.currency))
    throw Error("A moeda da loja Shopify não corresponde à loja escolhida no Cortex; nenhuma encomenda foi importada.");
  const missingCost: string[] = [], missingProducts: string[] = [];
  return {
    pageInfo: shopifyOrders.orders.pageInfo,
    ShopifyOrders : await mappingShopifyOrders(shopifyOrders.orders.nodes, store.id, missingCost, undefined, missingProducts),
    missingCost, missingProducts,
  };
}
