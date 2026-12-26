import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { productsFromCsv, parseCsv } from "../backend/services/research.js";
import {
  validateInputs,
  saveInputs,
  readInputs,
} from "../backend/services/inputs.js";
import { createApp } from "../backend/app.js";
import { config } from "../backend/config.js";
import jwt from "jsonwebtoken";
import { env } from "../backend/configs/env.js";
const csv =
  'Product name,Worth testing?,TESTED,Competitor ad link,Competitor store link\r\n"Cream, gentle", Yes ,FALSE,https://example.com/ad,https://example.com/store\r\nSoap,No,TRUE,,\r\n,,FALSE,,\r\n';
const inputs = {
  advertorialUrl: "https://example.com/article",
  salesPageUrl: "https://example.com/sale",
  createBrand: false,
  symbol: false,
  productImage: null,
  locale: "nl-NL",
  currency: "EUR",
};
test("CSV: quoted cells, empty rows, explicit approval and stable identity", () => {
  const p = productsFromCsv(csv);
  assert.equal(p.length, 2);
  assert.equal(p[0].name, "Cream, gentle");
  assert.equal(p[0].approved, true);
  assert.equal(p[1].approved, false);
  assert.equal(p[1].tested, true);
  assert.equal(productsFromCsv(csv.replace(" Yes ", "No"))[0].id, p[0].id);
  assert.deepEqual(parseCsv('a,b\n"line\nnext","say ""hi"""')[1], [
    "line\nnext",
    'say "hi"',
  ]);
});
test("Inputs: no brand/photo required, reject unsafe URL and fake image", () => {
  assert.equal(validateInputs(inputs).productImage, null);
  assert.throws(() =>
    validateInputs({ ...inputs, advertorialUrl: "javascript:alert(1)" }),
  );
  assert.throws(() => validateInputs({ ...inputs, createBrand: "yes" }));
  assert.throws(() =>
    validateInputs({ ...inputs, productImage: "data:image/png;base64,YWJj" }),
  );
});
test("Inputs accept 1–3 complete competitors and normalize legacy JSON", () => {
  const competitor = {
    advertorialUrl: inputs.advertorialUrl,
    salesPageUrl: inputs.salesPageUrl,
  };
  assert.equal(validateInputs(inputs).competitors.length, 1);
  for (const count of [1, 2, 3])
    assert.equal(
      validateInputs({
        ...inputs,
        competitors: Array.from({ length: count }, () => ({ ...competitor })),
      }).competitors.length,
      count,
    );
  assert.throws(() => validateInputs({ ...inputs, competitors: [] }));
  assert.throws(() =>
    validateInputs({ ...inputs, competitors: Array(4).fill(competitor) }),
  );
  assert.throws(() =>
    validateInputs({
      ...inputs,
      competitors: [
        competitor,
        { advertorialUrl: "https://example.com/missing" },
      ],
    }),
  );
});
test("Advertorial is optional while the sales page remains required", () => {
  const withoutAdvertorial = validateInputs({
    ...inputs,
    competitors: [
      { advertorialUrl: "", salesPageUrl: "https://example.com/product" },
    ],
  });
  assert.equal(withoutAdvertorial.competitors[0].advertorialUrl, null);
  assert.equal(
    withoutAdvertorial.competitors[0].salesPageUrl,
    "https://example.com/product",
  );
  assert.throws(() =>
    validateInputs({
      ...inputs,
      competitors: [{ advertorialUrl: "", salesPageUrl: "" }],
    }),
  );
});
test("Persistence survives a new read", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ecomm-input-"));
  try {
    await saveInputs(dir, "test", validateInputs(inputs));
    assert.equal(
      (await readInputs(dir, "test")).inputs.competitors[0].salesPageUrl,
      inputs.salesPageUrl,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("API blocks unapproved product and preserves approved inputs", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ecomm-api-"));
  let products = productsFromCsv(csv);
  const app = createApp({ ...config, dataDir: dir }, async () => products);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const protectedPage = await fetch(`${base}/dashboard`, {
      redirect: "manual",
    });
    assert.equal(protectedPage.status, 303);
    assert.match(protectedPage.headers.get("location") ?? "", /^\/login\?next=/);
    assert.equal((await fetch(`${base}/api/status`)).status, 401);
    const token = jwt.sign(
      { email: env.adminEmail, role: "admin" },
      env.jwtSecret,
      {
        subject: "test-admin",
        algorithm: "HS256",
        issuer: env.jwtIssuer,
        audience: env.jwtAudience,
        expiresIn: "5m",
      },
    );
    const authenticatedHeaders = {
      Origin: base,
      Cookie: `${env.adminCookieName}=${encodeURIComponent(token)}`,
    };
    const post = (id: string) =>
      fetch(`${base}/api/inputs/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authenticatedHeaders },
        body: JSON.stringify({ ...inputs, locale: "en-GB", currency: "GBP" }),
      });
    assert.equal((await post(products[1].id)).status, 403);
    assert.equal((await post(products[0].id)).status, 200);
    const record = await (
      await fetch(`${base}/api/inputs/${products[0].id}`, {
        headers: authenticatedHeaders,
      })
    ).json();
    assert.equal(record.status, "inputs_saved");
    assert.equal(record.inputs.currency, "GBP");
    assert.equal(record.inputs.locale, "en-GB");
    assert.equal(
      (await readInputs(dir, products[0].id)).inputs.currency,
      "GBP",
    );
    const runtime = await (
      await fetch(`${base}/api/status`, { headers: authenticatedHeaders })
    ).json();
    assert.equal(runtime.inputSchema, 10);
    const deployedOrigin = `https://127.0.0.1:${(server.address() as { port: number }).port}`;
    assert.equal(
      (
        await fetch(`${base}/js/cortex-shell.js`, {
          headers: { Origin: deployedOrigin },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${base}/api/logout`, {
          method: "POST",
          headers: { Origin: "https://attacker.example" },
        })
      ).status,
      403,
    );
    products[0].approved = false;
    assert.equal((await post(products[0].id)).status, 403);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
    await rm(dir, { recursive: true, force: true });
  }
});

test("payments are optional, validated and never redo the brand", async () => {
  const { brandInputs, paymentsOf } = await import("../backend/services/inputs.js");
  const base = { competitors: [{ advertorialUrl: null, salesPageUrl: "https://example.com/p" }], createBrand: false, productImage: null, locale: "nb-NO", currency: "NOK" };
  const old = validateInputs(base), shopify = validateInputs({ ...base, payments: "shopify", bundleUnit: { name: " sett ", pieces: "8" } });
  assert.equal("payments" in old, false);
  assert.equal(paymentsOf(old), "both");
  assert.equal(shopify.payments, "shopify");
  assert.deepEqual(shopify.bundleUnit, { name: "sett", pieces: 8 });
  assert.deepEqual(brandInputs(shopify), brandInputs(old));
  assert.throws(() => validateInputs({ ...base, payments: "paypal" }), /pagamentos/);
  assert.throws(() => validateInputs({ ...base, bundleUnit: { pieces: "1,5" } }), /Peças/);
});
