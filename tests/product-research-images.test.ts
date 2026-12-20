import assert from "node:assert/strict";
import { test } from "node:test";
import { cacheCandidateImages, cacheImage, isCacheableImageUrl, type ImageStore } from "../backend/services/productResearchImages.js";

function fakeStore(fail = false) {
  const fetched: string[] = [];
  const uploaded: string[] = [];
  const store: ImageStore = {
    async fetchImage(url) { fetched.push(url); if (fail) throw Error("HTTP 403"); return { bytes: new Uint8Array([1, 2, 3]), contentType: "image/jpeg" }; },
    async upload(path) { uploaded.push(path); return `https://storage.example/${path}`; },
  };
  return { store, fetched, uploaded };
}

test("Only HTTPS images from known CDNs are copied", () => {
  assert.equal(isCacheableImageUrl("https://scontent.flis12-1.fna.fbcdn.net/v/t39/1_n.jpg?oe=6B2ACC3D"), true);
  assert.equal(isCacheableImageUrl("https://img.funnelish.com/1/0/a.webp"), true);
  assert.equal(isCacheableImageUrl("https://cdn.shopify.com/s/files/a.png"), true);
  for (const url of ["http://scontent.fbcdn.net/a.jpg", "https://evil.com/fbcdn.net.jpg", "https://fbcdn.net.evil.com/a.jpg", "https://localhost/a.jpg", "https://169.254.169.254/latest", "not a url"])
    assert.equal(isCacheableImageUrl(url), false, url);
});

test("A copied image gets a permanent URL that ignores the expiring signature", async () => {
  const { store, uploaded } = fakeStore();
  const a = await cacheImage("https://scontent.x.fbcdn.net/v/t39/1_n.jpg?oe=AAA&oh=1", store);
  const b = await cacheImage("https://scontent.x.fbcdn.net/v/t39/1_n.jpg?oe=BBB&oh=2", store);
  assert.match(a!, /^https:\/\/storage\.example\/candidates\/[a-f0-9]{32}\.jpg$/);
  assert.equal(a, b);
  assert.equal(uploaded.length, 2);
});

test("Images that cannot or must not be copied keep their original URL", async () => {
  const failing = fakeStore(true);
  const url = "https://scontent.x.fbcdn.net/v/a.jpg";
  assert.equal(await cacheImage(url, failing.store), url);
  const other = fakeStore();
  assert.equal(await cacheImage("https://example.com/a.jpg", other.store), "https://example.com/a.jpg");
  assert.equal(other.fetched.length, 0);
  assert.equal(await cacheImage(null, other.store), null);
});

test("Every candidate image in a payload is replaced by its stored copy", async () => {
  const { store } = fakeStore();
  const base = { name: "P", brand: null, category: null, competitorUrl: "https://a.com/adv", advertorialUrl: null, salesPageUrl: null, metaAdsLibraryUrl: null, market: "GB", language: null, price: null, reach: null, summary: "s", selectionReason: "r", angles: [], evidence: [] };
  const result = await cacheCandidateImages({ runId: "r", researchedAt: "2026-12-18T00:00:00.000Z", products: [{ ...base, imageUrl: "https://scontent.x.fbcdn.net/a.jpg" }, { ...base, imageUrl: null }] }, store);
  assert.match(result.products[0].imageUrl!, /^https:\/\/storage\.example\//);
  assert.equal(result.products[1].imageUrl, null);
});
