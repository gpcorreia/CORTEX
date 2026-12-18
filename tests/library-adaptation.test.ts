import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseHTML } from "linkedom";
import { adaptLibraryComponents, withoutConsumed } from "../backend/services/libraryAdaptation.js";

const dir = "funnelish-library/auditoria-templates-louvidian/Templates/sales-page/components/adaptation";
async function catalogue() {
  const out: Record<string, any> = {};
  for (const name of ["comparison-table", "reviews"]) {
    const html = await readFile(path.join(dir, name, "desktop.html"), "utf8");
    out[name] = { markup: { desktop: html, mobile: html }, cards: name === "reviews" ? 9 : undefined };
  }
  return out;
}
const page = (body: string) => parseHTML(`<html><body><main>${body}</main></body></html>`).document;
const row = (n: number, feature: string, other = "❌") =>
  `<tr><td data-funnel-block="f${n}">${feature}</td><td><span data-funnel-block="y">✅</span></td><td><span data-funnel-block="n${n}">${other}</span></td></tr>`;

test("a competitor comparison table and its mobile cards become our comparison table", async () => {
  const d = page(`<section data-visual-node="a-v1"><div data-visual-node="a-v2"><h3 data-funnel-block="t">3 features that count</h3><p data-funnel-block="s">Hammer vs. Pro</p></div>
    <div data-visual-node="a-v3"><table><thead><tr><th>Feature</th><th data-funnel-block="p">Pro</th><th data-funnel-block="o">Cheap hammer</th></tr></thead>
    <tbody>${row(1, "Breaks glass", "⚠️ Needs a swing")}${row(2, "Works underwater")}${row(3, "Cuts belts")}</tbody></table></div>
    <div class="mobile-cards" data-visual-node="a-v4"><div class="r"><div data-funnel-block="f1">Breaks glass</div><div>✅</div><div>❌</div></div></div>
    <div data-funnel-block="after">Final score</div></section>`);
  const trace = adaptLibraryComponents(d.querySelector("main")!, await catalogue(), "desktop");
  assert.equal(trace[0].component, "comparison-table");
  assert.deepEqual(trace[0].nodes, ["v2", "v3", "v4"]);
  assert.match(trace[0].notes.join(), /parcial/);
  assert.equal(d.querySelector("table"), null);
  const ours = d.querySelector("[data-library-adapted=comparison-table]")!;
  assert.equal(ours.querySelector('[data-component-field="f1"]')!.getAttribute("data-funnel-block"), "t");
  assert.equal(ours.querySelector('[data-component-field="f3"]')!.textContent, "Cheap hammer");
  assert.equal(ours.querySelector('[data-component-field="f5"]')!.getAttribute("data-funnel-block"), "f2");
  assert.equal(ours.querySelector('[data-component-field="f7"]')!.textContent, ""); // emptied, removed by finishComparison
  assert.ok(d.querySelector('[data-funnel-block="after"]'), "content after the table stays");
});

test("customer comments become our comment cards; guarantee cards do not", async () => {
  const card = (n: number, name: string, extra = "") =>
    `<div class="rv-card"><img src="/api/x/${n}.webp"><div class="rv-name" data-funnel-block="n${n}">${name}</div><span class="rv-verified" data-funnel-block="v">Verified</span><div class="rv-stars" data-funnel-block="st">★★★★★</div><div class="rv-topic" data-funnel-block="h${n}">Topic ${n}</div><div class="rv-text" data-funnel-block="x${n}">I tested it on an old car window and it worked the very first time.${extra}</div></div>`;
  const d = page(`<section><h2 data-funnel-block="title" data-visual-node="a-v1">Thousands trust it</h2>
    <div class="rating" data-visual-node="a-v2"><div data-funnel-block="score">4.9</div><div data-funnel-block="count">Based on 3,728 reviews</div></div>
    <div class="rv-grid" data-visual-node="a-v3">${card(1, "Oliver R.")}${card(2, "Nina F.")}${card(3, "Mark H.")}${card(4, "Laura W.")}</div></section>
    <section><h2 data-funnel-block="g">Our guarantee</h2><div class="guarantee-cards"><div class="g-card"><h3 data-funnel-block="g1">60 days</h3><p data-funnel-block="g2">Not happy? Send it back within sixty days for a full refund.</p></div><div class="g-card"><h3 data-funnel-block="g3">Free returns</h3><p data-funnel-block="g4">We pay the return shipping, no questions asked at all.</p></div></div></section>`);
  const trace = adaptLibraryComponents(d.querySelector("main")!, await catalogue(), "desktop", ["funil/market-flags/nl.png", "funil/market-flags/be.png"]);
  assert.equal(trace.length, 1);
  assert.deepEqual(trace[0].nodes, ["v1", "v2", "v3"]);
  const ours = d.querySelector("[data-library-adapted=reviews]")!;
  assert.equal(ours.querySelector('[data-component-field="f1"]')!.getAttribute("data-funnel-block"), "title");
  assert.match(ours.querySelector('[data-component-field="f2"]')!.textContent!, /4\.9 Based on 3,728 reviews/);
  assert.equal(ours.querySelector('[data-component-field="f3"]')!.textContent, "Oliver R.");
  assert.equal(ours.querySelector('[data-component-field="f4"] strong')!.getAttribute("data-funnel-block"), "h1");
  assert.equal(ours.querySelector('img[data-component-image="i0"]')!.getAttribute("src"), "/api/x/1.webp");
  assert.equal(ours.querySelector('img[data-component-image="i1"]')!.getAttribute("src"), "project:funil/market-flags/nl.png");
  assert.equal(ours.querySelector('img[data-component-image="i3"]')!.getAttribute("src"), "project:funil/market-flags/be.png");
  assert.ok(!ours.textContent!.includes("Verified"));
  // The four cards share one sliding row (carousel); sample cards 5–9 are gone.
  const rows = [...ours.querySelectorAll(".el-615211")];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].querySelectorAll(":scope > .container-box").length, 4);
  assert.ok(rows[0].hasAttribute("data-review-carousel"));
  assert.match(ours.querySelector("style")!.textContent!, /scroll-snap-type:x mandatory/);
  // The guarantee section is untouched.
  assert.ok(d.querySelector(".guarantee-cards"));
  // The AI plan no longer touches these nodes.
  const ops = [{ nodes: { desktop: ["v3"] } }, { nodes: { desktop: [] as string[] } }];
  assert.equal(withoutConsumed(ops, d.querySelector("main")!, "desktop").length, 1);
});

test("a review grid with fewer than five stars is left as the competitor's", async () => {
  const d = page(`<div class="rv-grid">${[1, 2].map((n) => `<div class="rv-card"><div class="rv-name" data-funnel-block="n${n}">Name ${n}</div><div class="rv-stars" data-funnel-block="s">★★★★</div><div data-funnel-block="x${n}">It was fine but the clip broke after two weeks of daily use.</div></div>`).join("")}</div>`);
  assert.equal(adaptLibraryComponents(d.querySelector("main")!, await catalogue(), "desktop").length, 0);
});
