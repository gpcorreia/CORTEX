import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  readdir,
  mkdir,
  writeFile,
  rm,
  access,
} from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  saveInputs,
  readInputs,
  type Inputs,
} from "../backend/services/inputs.js";
const inputs: Inputs = {
  competitors: [
    {
      advertorialUrl: "https://example.com/article",
      salesPageUrl: "https://example.com/product",
    },
  ],
  createBrand: true,
  sameProduct: true,
  symbol: false,
  productImage: null,
  locale: "nl-NL",
  currency: "EUR",
};
test("saving parameters creates the whole project and keeps only an ID locator in data/inputs", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "input-project-")),
    dir = path.join(root, "data/inputs"),
    id = "a".repeat(24);
  try {
    const saved = await saveInputs(dir, id, inputs, "New Product");
    assert.equal(path.basename(saved.projectPath), "new-product-nl-nl");
    for (const p of [
      "ads/copy",
      "ads/generator",
      "advertorial/copy",
      "advertorial/generator",
      "brand",
      "content/copy",
      "content/generator",
      "funil",
      "run",
      "ads/creative_strategy.md",
      "inputs.json",
      "run/parameters.json",
    ])
      await access(path.join(saved.projectPath, p));
    const locator = JSON.parse(
      await readFile(path.join(dir, id + ".json"), "utf8"),
    );
    assert.equal(locator.inputs, undefined);
    assert.equal(locator.projectFolder, "new-product-nl-nl");
    const json = JSON.parse(
      await readFile(path.join(saved.projectPath, "inputs.json"), "utf8"),
    );
    assert.deepEqual(json.inputs, inputs);
    assert.equal(json.productId, id);
    assert.equal((await readInputs(dir, id)).projectPath, saved.projectPath);
    await writeFile(
      path.join(saved.projectPath, "ads/creative_strategy.md"),
      "Existing creative",
    );
    await writeFile(
      path.join(saved.projectPath, "product.md"),
      "Manual product notes",
    );
    await Promise.all([
      saveInputs(dir, id, inputs, "New Product"),
      saveInputs(dir, id, { ...inputs, symbol: true }, "New Product"),
    ]);
    assert.deepEqual(await readdir(path.join(root, "projects")), [
      "new-product-nl-nl",
    ]);
    assert.equal(
      await readFile(path.join(saved.projectPath, "product.md"), "utf8"),
      "Manual product notes",
    );
    assert.equal(
      await readFile(
        path.join(saved.projectPath, "ads/creative_strategy.md"),
        "utf8",
      ),
      "Existing creative",
    );
    const second = await saveInputs(dir, "b".repeat(24), inputs, "New Product");
    assert.notEqual(saved.projectPath, second.projectPath);
    const changed = await saveInputs(
      dir,
      id,
      { ...inputs, locale: "nl-BE" },
      "New Product",
    );
    assert.equal(path.basename(changed.projectPath), "new-product-nl-be");
    assert.equal(
      JSON.parse(
        await readFile(path.join(saved.projectPath, "inputs.json"), "utf8"),
      ).inputs.locale,
      "nl-NL",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("legacy inputs adopt their existing project only on explicit save and preserve the original record", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "legacy-input-project-")),
    dir = path.join(root, "inputs"),
    id = "c".repeat(24),
    project = path.join(root, "projects/existing-nl-nl");
  try {
    await mkdir(dir, { recursive: true });
    await mkdir(project, { recursive: true });
    await mkdir(path.join(root, "workflows"));
    const legacy = { productId: id, productName: "Existing", inputs };
    await writeFile(path.join(dir, id + ".json"), JSON.stringify(legacy));
    await writeFile(
      path.join(root, "workflows", id + ".json"),
      JSON.stringify({ productId: id, projectPath: project }),
    );
    assert.deepEqual(await readInputs(dir, id), legacy);
    assert.equal((await readdir(project)).length, 0);
    const saved = await saveInputs(dir, id, inputs, "Existing");
    assert.equal(saved.projectPath, project);
    assert.deepEqual(
      JSON.parse(
        await readFile(path.join(project, "run/inputs-legacy.json"), "utf8"),
      ),
      legacy,
    );
    assert.deepEqual(await readdir(path.join(root, "projects")), [
      "existing-nl-nl",
    ]);
    await writeFile(
      path.join(dir, id + ".json"),
      JSON.stringify({ productId: id, projectFolder: "../elsewhere" }),
    );
    await assert.rejects(readInputs(dir, id), /inválida/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
