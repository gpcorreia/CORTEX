import assert from "node:assert/strict";
import { test } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../backend/app.js";
import { config } from "../backend/config.js";
import { env } from "../backend/configs/env.js";
import type { Product } from "../backend/services/research.js";

const product = (id: string, store: string): Product => ({
  id, name: id, approved: true, tested: false,
  fields: { "Competitor store link": store, "Private notes": "not returned" },
});

test("GET /api/competitors returns only unique Meta search links, requires auth and propagates provider errors", async () => {
  let calls = 0;
  let products = [
    product("one", "https://www.beta.example/product"),
    product("one", "https://beta.example/other"),
    product("two", "https://beta.example/second"),
    product("three", "https://alpha.example/item"),
    product("four", ""),
  ];
  let fail = false;
  const app = createApp(config, async () => {
    calls++;
    if (fail) throw new Error("Research temporarily unavailable");
    return products;
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = `http://127.0.0.1:${address.port}/api/competitors`;
    assert.equal((await fetch(url)).status, 401);
    assert.equal(calls, 0);

    const token = jwt.sign({ email: env.adminEmail, role: "admin" }, env.jwtSecret, {
      subject: "test-admin", algorithm: "HS256", issuer: env.jwtIssuer,
      audience: env.jwtAudience, expiresIn: "5m",
    });
    const headers = { Cookie: `${env.adminCookieName}=${encodeURIComponent(token)}` };
    const response = await fetch(url, { headers });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const data = await response.json();
    assert.ok(Array.isArray(data));
    assert.equal(data.length, 2);
    assert.deepEqual(data.map((c: { link: string }) => {
      assert.deepEqual(Object.keys(c), ["link"]);
      const adsUrl = new URL(c.link);
      assert.equal(adsUrl.hostname, "www.facebook.com");
      assert.equal(adsUrl.pathname, "/ads/library/");
      return adsUrl.searchParams.get("q");
    }), ["https://alpha.example", "https://beta.example"]);
    assert.ok(!JSON.stringify(data).includes("Private notes"));

    products = [];
    const empty = await fetch(url, { headers });
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), []);

    fail = true;
    const failed = await fetch(url, { headers });
    assert.equal(failed.status, 502);
    assert.deepEqual(await failed.json(), { error: "Research temporarily unavailable" });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
