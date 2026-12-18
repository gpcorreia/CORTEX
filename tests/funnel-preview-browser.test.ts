import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import sharp from "sharp";
import { sanitizeCapture } from "../backend/services/funnelCapture.js";
import { renderComposedPage } from "../backend/services/templateComposition.js";

test("Sandboxed local preview displays localized text and local media without running competitor code", async () => {
  const capture = sanitizeCapture({
    url: "https://example.com",
    title: "Source",
    language: "en",
    css: "body{font-family:Arial}",
    backgrounds: [],
    html: '<body><h1>Strong source</h1><p>Keep the emotion.</p><img src="https://example.com/product.png" width="20" height="20"><script>window.competitorScriptRan=true</script></body>',
  });
  const translations = Object.fromEntries(
    capture.blocks.map((b) => [
      b.id,
      b.source.replace("Strong source", "Krachtige tekst"),
    ]),
  );
  const html = renderComposedPage(capture, translations, "nl-NL", {
    m1: "/image.webp",
  });
  const image = await sharp({
    create: { width: 20, height: 20, channels: 4, background: "green" },
  })
    .webp()
    .toBuffer();
  const server = createServer((req, res) => {
    if (req.url === "/image.webp") {
      res.setHeader("Content-Type", "image/webp");
      res.end(image);
      return;
    }
    res.setHeader("Content-Type", "text/html");
    if (req.url === "/preview") {
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; img-src 'self' data:; font-src 'self'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'; sandbox",
      );
      res.end(html);
    } else
      res.end(
        '<!doctype html><iframe src="/preview" sandbox="" width="390" height="500"></iframe>',
      );
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.goto(
      `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    );
    const preview = page.frameLocator("iframe");
    await preview.getByRole("heading", { name: "Krachtige tekst" }).waitFor();
    assert.equal(
      await preview
        .locator("img")
        .evaluate((n: HTMLImageElement) => n.naturalWidth),
      20,
    );
    assert.equal(
      await preview
        .locator("body")
        .evaluate(() =>
          Boolean(
            (window as unknown as Record<string, unknown>).competitorScriptRan,
          ),
        ),
      false,
    );
    assert.equal(
      await preview.locator("p").evaluate((node) => getComputedStyle(node).fontSize),
      "16px",
    );
    assert.equal(
      await preview.locator("h1").evaluate((node) => getComputedStyle(node).fontSize),
      "32px",
    );
  } finally {
    await browser.close();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
