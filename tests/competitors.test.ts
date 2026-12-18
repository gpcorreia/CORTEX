import { test } from "node:test";
import assert from "node:assert/strict";
import {
  competitorDomains,
  getFacebookCompetitorAdsUrl,
  competitorsFromProducts,
  type Product,
} from "../backend/services/research.js";
test("Unique hostnames ignore www, case, product paths and tracking", () => {
  assert.deepEqual(
    competitorDomains([
      "https://WWW.Example.com/a?x=1",
      "http://example.com/b",
      "https://example.com./c",
      "not a url",
      "javascript:alert(1)",
      "https://shop.example.com/p",
    ]),
    ["example.com", "shop.example.com"],
  );
});
test("Multiple store links in one cell and safe Meta query", () => {
  const links = getFacebookCompetitorAdsUrl([
    "https://a.com/a // https://b.com/b",
    "https://www.a.com/c",
  ]);
  assert.equal(links.length, 2);
  assert.deepEqual(
    links.map((l) => new URL(l).searchParams.get("q")),
    ["https://a.com", "https://b.com"],
  );
  assert.ok(links.every((l) => new URL(l).hostname === "www.facebook.com"));
});
test("One competitor per domain, counts distinct products including unapproved", () => {
  const product = (id: string, link: string): Product => ({
    id,
    name: id,
    approved: false,
    tested: false,
    fields: { "Competitor store link": link },
  });
  const result = competitorsFromProducts([
    product("1", "https://www.example.com/a"),
    product("2", "https://example.com/b"),
    product("3", "bad cell"),
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].productCount, 2);
  assert.equal(result[0].domain, "example.com");
});
