import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { applyStepProducts, bundleTag, desiredCheckout, displayPrice, formatMoney, planStep, type StepProduct } from "../backend/services/funnelishProducts.js";
import type { FunnelishApi } from "../backend/services/funnelishApi.js";
import { validateInputs } from "../backend/services/inputs.js";

const ob: StepProduct = { id: 10, name: "Priority Shipping", price: 3.95, is_ob: true, order_index: 0, config: "{\"tag\":\"\"}" };
const template = (id: number, q: number, order: number): StepProduct => ({
  id, name: `${q} x Product™`, price: 20 + q * 10, is_ob: false, order_index: order,
  config: JSON.stringify({ highlight: false, tag: "60% KORTING", color: "#ff9204", size: "small", top_tag: "‎ ", default: q === 2 }),
  image_url: "https://images.funnelish.com/82460/1167011/1782347047-istockphoto-1980276924-612x612.jpg",
});

test("Money, tags and the price block follow the template", () => {
  assert.equal(formatMoney(39.95, "nl-NL", "EUR"), "€39,95");
  assert.equal(formatMoney(80, "de-DE", "EUR"), "€80");
  assert.equal(bundleTag({ quantity: 3, price: 49.95, compareAtPrice: 180 }, "nl-NL", "EUR"), "2+1 GRATIS");
  assert.equal(bundleTag({ quantity: 5, price: 69.95, compareAtPrice: 300 }, "fr-FR", "EUR"), "3+2 OFFERT");
  assert.equal(bundleTag({ quantity: 1, price: 39.95, compareAtPrice: 80 }, "de-DE", "EUR"), "SPAREN €40");
  assert.equal(bundleTag({ quantity: 2, price: 59.95, compareAtPrice: 160, tag: " SPAREN 100€ " }, "de-DE", "EUR"), "SPAREN 100€");
  assert.equal(displayPrice(39.95, 80, "de-DE", "EUR"),
    '<p style="text-align: right;"><s>€80</s>,-</p><h3 style="text-align: right;"><span style="color: rgb(225, 60, 57);"><strong>€39,95</strong></span></h3>');
});

test("Checkout plan reuses template slots, keeps the order bump and adds or removes bundles", () => {
  const current = [ob, template(3, 3, 1), template(2, 2, 2), template(1, 1, 3)];
  const desired = desiredCheckout([
    { quantity: 5, price: 69.95, compareAtPrice: 300 }, { quantity: 1, price: 29.95, compareAtPrice: 60 },
    { quantity: 3, price: 49.95, compareAtPrice: 180 }, { quantity: 2, price: 39.95, compareAtPrice: 120 },
  ], "Knipora", "nl-NL", "EUR", { 1: "https://images.funnelish.com/x/pack-1.webp" });
  const plan = planStep(current, desired, "#15D7AE");
  assert.ok(plan.ops);
  assert.deepEqual(plan.ops.map((o) => o.kind), ["put", "put", "put", "post"]);
  const products = plan.ops.map((o) => (o as any).product as StepProduct);
  assert.deepEqual(products.map((p) => p.name), ["1 x Knipora™", "2 x Knipora™", "3 x Knipora™", "5 x Knipora™"]);
  assert.deepEqual(products.map((p) => p.order_index), [1, 2, 3, 4]);
  assert.equal(products[3].id, null);
  assert.equal(products[0].image_url, "https://images.funnelish.com/x/pack-1.webp");
  const configs = products.map((p) => JSON.parse(p.config!));
  assert.deepEqual(configs.map((c) => c.default), [false, true, false, false]);
  assert.deepEqual(configs.map((c) => c.tag), ["BESPAAR €30", "BESPAAR €80", "2+1 GRATIS", "3+2 GRATIS"]);
  assert.ok(configs.every((c) => c.color === "#15D7AE" && c.size === "small"));
  assert.ok(!plan.ops.some((o) => o.kind !== "delete" && o.product.id === ob.id));

  const fewer = planStep(current, desired.slice(0, 2), undefined);
  assert.deepEqual(fewer.ops!.map((o) => o.kind), ["put", "put", "delete"]);
});

test("Hand-edited step products are never overwritten", () => {
  const edited = { ...template(2, 2, 2), name: "2 x Enerya™", image_url: "https://images.funnelish.com/113091/0/pack-2.webp" };
  const desired = desiredCheckout([{ quantity: 2, price: 39.95, compareAtPrice: 120 }], "Enerya", "de-DE", "EUR");
  const plan = planStep([ob, template(3, 3, 1), edited], desired, undefined);
  assert.equal(plan.ops, null);
  assert.match(plan.reason!, /à mão/);
  // ...unless it is exactly what we sent last time.
  const ours = planStep([ob, edited], desired, undefined, [{ id: edited.id!, name: edited.name, price: edited.price, display_price: edited.display_price as any }]);
  assert.ok(ours.ops);
});

test("Bundles and upsell are validated in the parameters sheet", () => {
  const base = {
    competitors: [{ advertorialUrl: "https://a.example/adv", salesPageUrl: "https://a.example/sales" }],
    createBrand: true, symbol: true, sameProduct: true, locale: "nl-NL", currency: "EUR",
  };
  const ok = validateInputs({ ...base, bundles: [{ quantity: "3", price: "49,95", compareAtPrice: "180", tag: "" }, { quantity: 1, price: 29.95, compareAtPrice: 60 }], upsell: { price: "24,95", compareAtPrice: "60" } } as any);
  assert.deepEqual(ok.bundles!.map((b) => [b.quantity, b.price, b.compareAtPrice]), [[1, 29.95, 60], [3, 49.95, 180]]);
  assert.deepEqual(ok.upsell, { price: 24.95, compareAtPrice: 60 });
  assert.throws(() => validateInputs({ ...base, bundles: [{ quantity: 2, price: 50, compareAtPrice: 40 }] } as any));
  assert.throws(() => validateInputs({ ...base, bundles: [{ quantity: 2, price: 50, compareAtPrice: 90 }, { quantity: 2, price: 40, compareAtPrice: 90 }] } as any));
});

test("Apply sets Checkout and Upsell-Purchase through the step products API, never the order bump", async () => {
  const project = await mkdtemp(path.join(tmpdir(), "products-"));
  await mkdir(path.join(project, "funil"), { recursive: true });
  await mkdir(path.join(project, "brand"), { recursive: true });
  await writeFile(path.join(project, "brand/pack-1-lifestyle-r1.webp"), "img1");
  const steps: Record<number, StepProduct[]> = {
    1: [ob, template(3, 3, 1), template(2, 2, 2), template(1, 1, 3)],
    2: [{ ...template(9, 1, 0), is_ob: null }],
  };
  const calls: string[] = [];
  let next = 100;
  const api = {
    async get(p: string) {
      if (p === "/wfunnels/7/steps") return [{ id: 1, name: "Checkout", type: 1 }, { id: 2, name: "Upsell-Purchase", type: 2 }, { id: 3, name: "Sales Page", type: 5 }];
      if (p === "/image-folders") return [{ id: 5, name: "Knipora" }];
      const m = p.match(/steps\/(\d+)\?include/);
      return { products: steps[+m![1]] };
    },
    async post(p: string, body: any) {
      calls.push("POST " + p);
      const step = +p.match(/steps\/(\d+)/)![1];
      steps[step].push({ ...body, id: next++ });
      return { status: 201, body: {} };
    },
    async put(p: string, body: any) {
      calls.push("PUT " + p + " " + body.id);
      const step = +p.match(/steps\/(\d+)/)![1];
      steps[step] = steps[step].map((x) => (x.id === body.id ? body : x));
      return { status: 200, body };
    },
    async delete(p: string) {
      calls.push("DELETE " + p);
      return { status: 204, body: "" };
    },
    async uploadImage(_bytes: Buffer, name: string) {
      calls.push("UPLOAD " + name);
      return "https://images.funnelish.com/1/5/" + name;
    },
  } as unknown as FunnelishApi;
  const record = await applyStepProducts(api, {
    funnelId: 7, projectPath: project, brand: "Knipora", locale: "nl-NL", currency: "EUR", colour: "#123456",
    bundles: [{ quantity: 1, price: 29.95, compareAtPrice: 60 }, { quantity: 2, price: 39.95, compareAtPrice: 120 }, { quantity: 3, price: 49.95, compareAtPrice: 180 }, { quantity: 5, price: 69.95, compareAtPrice: 300 }],
    upsell: { price: 24.95, compareAtPrice: 60 }, bundleImages: { 1: "brand/pack-1-lifestyle-r1.webp" },
  });
  assert.ok(record.completedAt);
  assert.equal(record.steps.checkout.status, "applied");
  assert.equal(record.steps.upsell.status, "applied");
  assert.ok(!calls.some((c) => c.includes(" 10")), "order bump untouched");
  assert.equal(calls.filter((c) => c.startsWith("UPLOAD")).length, 1, "same photo uploaded once");
  assert.deepEqual(steps[2].map((p) => [p.name, p.price]), [["1 x Knipora™", 24.95]]);
  assert.equal(JSON.parse(steps[2][0].config!).tag, "");
  assert.deepEqual(steps[1].filter((p) => !p.is_ob).map((p) => p.name).sort(), ["1 x Knipora™", "2 x Knipora™", "3 x Knipora™", "5 x Knipora™"]);
  const saved = JSON.parse(await readFile(path.join(project, "funil/funnelish-products.json"), "utf8"));
  assert.equal(saved.steps.checkout.sent.length, 4);

  // A second run recognises its own products and updates them again; hand edits stop it.
  const again = await applyStepProducts(api, { funnelId: 7, projectPath: project, brand: "Knipora", locale: "nl-NL", currency: "EUR", bundles: [{ quantity: 2, price: 44.95, compareAtPrice: 120 }], bundleImages: {} });
  assert.equal(again.steps.checkout.status, "applied");
  steps[1] = steps[1].map((p) => (p.name === "2 x Knipora™" ? { ...p, price: 41 } : p));
  const edited = await applyStepProducts(api, { funnelId: 7, projectPath: project, brand: "Knipora", locale: "nl-NL", currency: "EUR", bundles: [{ quantity: 2, price: 44.95, compareAtPrice: 120 }], bundleImages: {} });
  assert.equal(edited.steps.checkout.status, "skipped");
});
