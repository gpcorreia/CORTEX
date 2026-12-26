import test from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { withReviewCards } from "../backend/services/reviewCards.js";

const card = (k: number, name: string, body: string, size: string) => `<div class="container-box"><div class="element-wrapper"><div class="img"><picture><img data-component-image="i${2 * k}" ${size} src="p${k}"></picture></div></div><img data-component-image="i${2 * k + 1}" width="37px" src="flag"><h2><span data-component-field="f${3 + 2 * k}">${name}</span></h2><p data-component-field="f${4 + 2 * k}"><span data-funnel-block="b${k}">${body}</span><span data-review-source-meta="" data-funnel-block="m${k}">★★★★★ <strong>Verifisert kunde</strong> · 5. desember 2026</span></p></div>`;
const page = `<!doctype html><html><head></head><body><div data-library-adapted="reviews"><div class="el-615211">${[
  card(0, '<strong>Lise V.</strong><span> · Oslo</span>', "«Myke håndklær. «Hotell» hjemme.»", 'width="345px" height="313px"'),
  card(1, "Thomas B. · Bergen", '"Helt <b>topp</b>"', 'width="100%" height="auto"'),
  card(2, "Rebekka H.", "Uten sitat, men «god» kvalitet", 'width="100%"'),
].join("")}</div></div><p>Oslo · «annet»</p></body></html>`;

test("section 4 shows the comments as the user's Funnelish cards", () => {
  const html = withReviewCards(page), { document } = parseHTML(html);
  const texts = (from: number) => [0, 1, 2].map((k) => document.querySelector(`[data-component-field="f${from + 2 * k}"]`)!);
  assert.deepEqual(texts(3).map((e) => e.textContent), ["Lise V.", "Thomas B.", "Rebekka H."]);
  assert.deepEqual(texts(4).map((e) => e.firstElementChild!.textContent), ["Myke håndklær. «Hotell» hjemme.", "Helt topp", "Uten sitat, men «god» kvalitet"]);
  assert.match(texts(4)[0].textContent!, /Verifisert kunde · 5\. desember 2026/);
  const photos = [0, 2, 4].map((i) => document.querySelector(`img[data-component-image="i${i}"]`)!);
  assert.equal(new Set(photos.map((p) => p.getAttribute("style"))).size, 1, "every photo has the same frame");
  assert.match(photos[0].getAttribute("style")!, /width:100% !important.*object-fit:cover/);
  assert.ok(photos.every((p) => !p.hasAttribute("width")));
  assert.equal(document.querySelector('img[data-component-image="i1"]')!.getAttribute("width"), "37px", "flags keep their size");
  assert.match(html, /<p>Oslo · «annet»<\/p>/, "nothing outside the cards changes");
  assert.equal(withReviewCards(html), html);
});
