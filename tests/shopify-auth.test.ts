import assert from "node:assert/strict";
import test from "node:test";
import {
  clearShopifyTokenCache,
  shopifyQuery,
} from "../backend/configs/shopify.js";

test("Shopify client credentials are exchanged once and cached for API calls", async () => {
  const previous = {
    domain: process.env.SHOPIFY_SHOP_DOMAIN,
    clientId: process.env.SHOPIFY_CLIENT_ID,
    clientSecret: process.env.SHOPIFY_CLIENT_SECRET,
    token: process.env.SHOPIFY_ADMIN_ACCESS_TOKEN,
    version: process.env.SHOPIFY_API_VERSION,
  };

  process.env.SHOPIFY_SHOP_DOMAIN = "example.myshopify.com";
  process.env.SHOPIFY_CLIENT_ID = "client-id";
  process.env.SHOPIFY_CLIENT_SECRET = "client-secret";
  process.env.SHOPIFY_ADMIN_ACCESS_TOKEN = "";
  process.env.SHOPIFY_API_VERSION = "2026-10";
  clearShopifyTokenCache();

  let tokenRequests = 0;
  let apiRequests = 0;
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input.toString();
    if (url.endsWith("/admin/oauth/access_token")) {
      tokenRequests += 1;
      assert.equal(init?.method, "POST");
      assert.match(String(init?.body), /grant_type=client_credentials/);
      return Response.json({
        access_token: "fresh-token",
        expires_in: 86399,
        scope: "read_orders",
      });
    }

    apiRequests += 1;
    assert.equal(
      new Headers(init?.headers).get("X-Shopify-Access-Token"),
      "fresh-token",
    );
    return Response.json({ data: { shop: { name: "Example" } } });
  }) as typeof fetch;

  try {
    const first = await shopifyQuery<{ shop: { name: string } }>(
      "query { shop { name } }",
      {},
      request,
    );
    const second = await shopifyQuery<{ shop: { name: string } }>(
      "query { shop { name } }",
      {},
      request,
    );

    assert.equal(first.shop.name, "Example");
    assert.equal(second.shop.name, "Example");
    assert.equal(tokenRequests, 1);
    assert.equal(apiRequests, 2);
  } finally {
    clearShopifyTokenCache();
    for (const [name, value] of Object.entries({
      SHOPIFY_SHOP_DOMAIN: previous.domain,
      SHOPIFY_CLIENT_ID: previous.clientId,
      SHOPIFY_CLIENT_SECRET: previous.clientSecret,
      SHOPIFY_ADMIN_ACCESS_TOKEN: previous.token,
      SHOPIFY_API_VERSION: previous.version,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("Shopify authentication reports an invalid client secret safely", async () => {
  const previous = {
    domain: process.env.SHOPIFY_SHOP_DOMAIN,
    clientId: process.env.SHOPIFY_CLIENT_ID,
    clientSecret: process.env.SHOPIFY_CLIENT_SECRET,
    token: process.env.SHOPIFY_ADMIN_ACCESS_TOKEN,
  };
  process.env.SHOPIFY_SHOP_DOMAIN = "example.myshopify.com";
  process.env.SHOPIFY_CLIENT_ID = "client-id";
  process.env.SHOPIFY_CLIENT_SECRET = "wrong-secret";
  process.env.SHOPIFY_ADMIN_ACCESS_TOKEN = "";
  clearShopifyTokenCache();

  const request = (async () =>
    Response.json(
      {
        error: "invalid_request",
        error_description: "Missing or invalid client secret",
      },
      { status: 400 },
    )) as typeof fetch;

  try {
    await assert.rejects(
      shopifyQuery("query { shop { name } }", {}, request),
      /Client Secret está em falta ou não corresponde ao Client ID/,
    );
  } finally {
    clearShopifyTokenCache();
    for (const [name, value] of Object.entries({
      SHOPIFY_SHOP_DOMAIN: previous.domain,
      SHOPIFY_CLIENT_ID: previous.clientId,
      SHOPIFY_CLIENT_SECRET: previous.clientSecret,
      SHOPIFY_ADMIN_ACCESS_TOKEN: previous.token,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
