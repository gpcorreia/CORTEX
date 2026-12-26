import test from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { loadLibrary } from "../backend/services/funnelishLibrary.js";
import { withStoreBundles } from "../backend/services/storePreview.js";

const cta = '<a data-original-href="#next-step" href="/checkout">Kjøp</a>';
const view = (name: string, comments: string) => `<div data-visual-layout="${name}"><section>${cta}<p>Gratis frakt</p></section>${comments}<section id="after">x</section><section class="contact">support@shop.example</section></div>`;
const page = (comments: string) => `<!doctype html><html><head></head><body>${view("desktop", comments)}${view("mobile", comments)}</body></html>`;
const opts = { library: loadLibrary(process.cwd()).bundles!, brandColour: "#3B3025", image: (f: string) => "data:image/webp;base64," + f,
  offers: { bundles: [{ quantity: 1, price: 1299, compareAtPrice: 2598 }, { quantity: 2, price: 2249, compareAtPrice: 4498 }], locale: "nb-NO", currency: "NOK", brand: "Towella", unit: { name: "sett", pieces: 8 }, images: { 1: "one", 2: "two" } } };

test("the local Shopify sales page shows the bundles after the comments, without scripts", () => {
  const { document } = parseHTML(withStoreBundles(page('<div data-library-component="reviews">Klant</div>'), opts));
  for (const name of ["desktop", "mobile"]) {
    const v = document.querySelector(`[data-visual-layout="${name}"]`)!, b = v.querySelector(`#bundles-${name}`)!;
    assert.equal(b.previousElementSibling!.getAttribute("data-library-component"), "reviews");
    assert.equal(b.querySelectorAll(".bo-card").length, 2);
    assert.match(b.textContent!.replace(/\s+/g, " "), /1 sett.*8 deler.*1 299 kr.*Gratis frakt/);
    assert.deepEqual([...b.querySelectorAll("img.bo-image")].map((i) => i.getAttribute("src")), ["data:image/webp;base64,one", "data:image/webp;base64,two"]);
    assert.equal(v.querySelector("a[data-original-href]")!.getAttribute("href"), `#bundles-${name}`);
  }
  assert.equal(document.querySelectorAll("script").length, 0);
});

test("without comments the bundles go above the contacts, as in the conversion", () => {
  const { document } = parseHTML(withStoreBundles(page(""), opts));
  assert.equal(document.querySelector("#bundles-desktop")!.nextElementSibling!.className, "contact");
});
