import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { discoverMedia } from "../backend/services/mediaCollector.js";
test("Discovery includes lazy images and native video without collecting icons", async () => {
  let documentRequests = 0;
  const server = createServer((req, res) => {
    if (req.url !== "/") {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader("Content-Type", "text/html");
    documentRequests++;
    res.end(`<!doctype html><title>Fixture</title><style>.mobile{display:none}@media(max-width:600px){.mobile{display:block}.desktop{display:none}}</style><h1>Fixture product</h1>
   <div class="image-slider"><img width="60" height="60" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" data-src="https://img.funnelish.com/1/second.gif?auto=compress,format&w=60"><img style="display:none" data-src="https://img.funnelish.com/1/hidden.webp?auto=compress,format&w=60"></div>
   <section class="desktop"><img src="/desktop-section.webp" width="400" height="300"></section><section class="mobile"><img src="/mobile-section.webp" width="350" height="300"></section>
   <picture><source media="(max-width:600px)" srcset="/picture-mobile.webp 1x"><img src="/picture-desktop.webp" width="300" height="250"></picture>
   <section><img width="400" height="300" src="/fallback.png" srcset="https://img.funnelish.com/1/full.webp?auto=compress,format&w=100% 1x"></section>
   <img width="24" height="24" src="/small-icon.png"><div style="display:none"><img width="400" height="300" data-src="https://img.funnelish.com/9/other-product-leftover.webp" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="></div><video src="/movie.mp4"></video><video class="__video" poster="/poster.jpg" data-src="/lazy.mp4" autoplay loop muted playsinline width="400" height="400"></video>`);
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const result = await discoverMedia(base + "/");
    assert.ok(result.capture?.html.includes("data-funnel-block"));
    assert.ok(
      result.capture?.blocks.some((b) => b.source === "Fixture product"),
    );
    assert.ok(result.capture?.css.includes("@media(max-width:767px)"));
    assert.ok(!result.capture?.html.includes("<style"));
    assert.equal(
      documentRequests,
      2,
      "Desktop and mobile must navigate independently",
    );
    const urls = result.assets.map((a) => a.url);
    for (const expected of [
      "https://img.funnelish.com/1/second.gif",
      "https://img.funnelish.com/1/hidden.webp",
      "https://img.funnelish.com/1/full.webp",
      base + "/movie.mp4",
      base + "/lazy.mp4",
      base + "/desktop-section.webp",
      base + "/mobile-section.webp",
      base + "/picture-desktop.webp",
      base + "/picture-mobile.webp",
    ])
      assert.ok(urls.includes(expected), expected);
    // A lazy video (data-src) stays a video: as an "image" the download dropped it.
    assert.equal(result.assets.find((a) => a.url === base + "/lazy.mp4")?.kind, "video");
    assert.ok(
      !urls.some(
        (url) =>
          url.includes("small-icon") || url.startsWith("data:") ||
          // hidden outside any carousel: the competitor's leftovers are not downloaded
          url.includes("other-product-leftover"),
      ),
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  }
});

test("srcset size variants of one picture collapse to its widest file", async () => {
  const { collapseSizeVariants } = await import("../backend/services/mediaCollector.js");
  const base = "https://cdn.shopify.com/s/files/1/x/files/hero.png?v=17";
  const out = collapseSizeVariants([
    ...[54, 246, 1946, 823].map((w) => ({ url: `${base}&width=${w}`, role: "section", width: 300 + w / 10, height: 200, kind: "image" }) as any),
    { url: "https://cdn.shopify.com/s/files/1/x/files/other.png?v=17&width=600", role: "product", width: 400, height: 400, kind: "image" } as any,
    { url: "https://cdn.shopify.com/s/files/1/x/files/other.png?v=17&width=1200", role: "section", width: 120, height: 120, kind: "image" } as any,
    { url: "https://cdn.shopify.com/s/files/1/x/files/plain.png?v=17&width=300", role: "section", width: 300, height: 300, kind: "image" } as any,
    { url: "https://cdn.shopify.com/s/files/1/x/files/plain.png?v=17", role: "section", width: 200, height: 200, kind: "image" } as any,
  ]);
  assert.equal(out.length, 3);
  const hero = out.find((c) => c.url.includes("hero"))!;
  assert.equal(new URL(hero.url).searchParams.get("width"), "1946");
  assert.equal(hero.width, 300 + 194.6);
  const other = out.find((c) => c.url.includes("other"))!;
  assert.equal(new URL(other.url).searchParams.get("width"), "1200");
  assert.equal(other.role, "product");
  assert.equal(other.width, 400);
  assert.equal(out.find((c) => c.url.includes("plain"))!.url, "https://cdn.shopify.com/s/files/1/x/files/plain.png?v=17");
});

test("a size variant the page loaded wins over a wider one it never loaded (keeps the archive match)", async () => {
  const { collapseSizeVariants } = await import("../backend/services/mediaCollector.js");
  const base = "https://cdn.shopify.com/s/files/1/x/files/gallery.png?v=1";
  const list = [246, 823, 1946].map((w) => ({ url: `${base}&width=${w}`, role: "section", width: 500, height: 500, kind: "image" }) as any);
  const [kept] = collapseSizeVariants(list, new Set([`${base}&width=246`, `${base}&width=823`]));
  assert.equal(new URL(kept.url).searchParams.get("width"), "823");
  assert.equal(new URL(collapseSizeVariants(list)[0].url).searchParams.get("width"), "1946", "nothing loaded: the widest");
});
