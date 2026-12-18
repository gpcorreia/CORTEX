import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { validateInputs } from "../backend/services/inputs.js";
import { prepareProductReference, productEditPolicy } from "../backend/services/productReference.js";

const base = { competitors: [{ advertorialUrl: "https://example.com/article", salesPageUrl: "https://example.com/product" }], createBrand: true, symbol: false, locale: "nl-NL", currency: "EUR", productImage: null };
test("same product allows branding without upload, replacement still requires photo", () => {
  assert.equal(validateInputs({ ...base, sameProduct: true }).sameProduct, true);
  assert.throws(() => validateInputs(base));
  assert.throws(() => validateInputs({ ...base, sameProduct: false }));
  assert.throws(() => validateInputs({ ...base, sameProduct: "yes" }));
  assert.match(productEditPolicy(validateInputs({ ...base, sameProduct: true })), /unbranded product.*MUST be keep/);
});

test("downloaded product reference is reused locally, without generation or changing source", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "same-product-"));
  try {
    await mkdir(path.join(root, "brand"));
    await mkdir(path.join(root, "content/copy"), { recursive: true });
    const bytes = await sharp({ create: { width: 20, height: 30, channels: 4, background: "#aa44bb" } }).webp({lossless:true}).toBuffer();
    const source = "content/copy/product.webp";
    await writeFile(path.join(root, source), bytes);
    const inputs = validateInputs({ ...base, sameProduct: true });
    const result = await prepareProductReference(root, 1, inputs, [{role:"product", original:source}]);
    assert.equal(result, "brand/reference-r1.webp");
    assert.deepEqual(await readFile(path.join(root,source)), bytes);
    assert.deepEqual(await sharp(await readFile(path.join(root,result))).raw().toBuffer(), await sharp(bytes).raw().toBuffer());
    await assert.rejects(prepareProductReference(root,2,inputs,[]), /imagens estáticas disponíveis/);
    await assert.rejects(prepareProductReference(root,2,inputs,[{role:"product",original:"../outside.webp"}]), /fora do projeto/);
    const fallback = await prepareProductReference(root, 2, inputs, [
      { role: "product", original: "content/copy/deleted.webp" },
      { role: "section", original: source },
    ]);
    assert.equal(fallback, "brand/reference-r2.webp");
    const selected = await prepareProductReference(root, 3, inputs, [], [{ source, animated: false }]);
    assert.equal(selected, "brand/reference-r3.webp");
  } finally { await rm(root,{recursive:true,force:true}); }
});
