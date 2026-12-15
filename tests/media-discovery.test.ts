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
   <img width="24" height="24" src="/small-icon.png"><video src="/movie.mp4"></video>`);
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
      base + "/desktop-section.webp",
      base + "/mobile-section.webp",
      base + "/picture-desktop.webp",
      base + "/picture-mobile.webp",
    ])
      assert.ok(urls.includes(expected), expected);
    assert.ok(
      !urls.some(
        (url) =>
          url.includes("small-icon") || url.startsWith("data:"),
      ),
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  }
});
