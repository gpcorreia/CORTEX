import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  syncPipeline,
  readPipeline,
  setWorkflowLifecycle,
  assertWorkflowActive,
  updatePipeline,
  lifecycleFor,
} from "../backend/services/workflowPipeline.js";
import type { Product } from "../backend/services/research.js";
import type { JobPaths } from "../backend/services/mediaJobs.js";
const product = (
  id: string,
  name: string,
  tested = false,
  approved = true,
): Product => ({ id: id.repeat(24), name, tested, approved, fields: {} });
test("approved product sync is idempotent, preserves lifecycle and survives source failure", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "workflow-pipeline-"));
  const paths: JobPaths = {
    root,
    inputsDir: path.join(root, "data/inputs"),
    stateDir: path.join(root, "data/workflows"),
    projectsDir: path.join(root, "projects"),
  };
  try {
    const first = product("a", "Product A"),
      second = product("b", "Product B"),
      old = product("c", "Old", true),
      rejected = product("d", "Rejected", false, false);
    assert.equal(
      (await syncPipeline(async () => [first, old, rejected], paths)).added
        .length,
      1,
    );
    await setWorkflowLifecycle(first.id, false, paths);
    const added = await syncPipeline(
      async () => [first, second, old, rejected],
      paths,
    );
    assert.deepEqual(
      added.added.map((p) => p.name),
      ["Product B"],
    );
    assert.equal(
      (await syncPipeline(async () => [first, second, old, rejected], paths))
        .added.length,
      0,
    );
    assert.deepEqual(
      (
        await syncPipeline(
          async () => [first, second, old, { ...rejected, approved: true }],
          paths,
        )
      ).added.map((p) => p.name),
      ["Rejected"],
    );
    await assert.rejects(assertWorkflowActive(first.id, paths), /desativado/);
    await assert.rejects(assertWorkflowActive(old.id, paths), /desativado/);
    await assertWorkflowActive(second.id, paths);
    const before = await readPipeline(paths);
    await assert.rejects(
      syncPipeline(async () => {
        throw Error("offline");
      }, paths),
      /offline/,
    );
    assert.deepEqual(await readPipeline(paths), before);
    await setWorkflowLifecycle(old.id, true, paths);
    assert.equal(
      lifecycleFor(await readPipeline(paths), old.id, old)?.active,
      true,
    );
    await syncPipeline(async () => [first, second, old, rejected], paths);
    await assertWorkflowActive(old.id, paths);
    await assert.rejects(
      syncPipeline(async () => [{ ...first, id: "bad" }], paths),
      /inválidos/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("concurrent lifecycle changes do not discard each other or the source snapshot", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "workflow-pipeline-"));
  const paths: JobPaths = {
    root,
    inputsDir: path.join(root, "data/inputs"),
    stateDir: path.join(root, "data/workflows"),
    projectsDir: path.join(root, "projects"),
  };
  try {
    await syncPipeline(
      async () => [product("a", "A"), product("b", "B")],
      paths,
    );
    await Promise.all([
      setWorkflowLifecycle("a".repeat(24), false, paths),
      setWorkflowLifecycle("b".repeat(24), false, paths),
    ]);
    const state = await readPipeline(paths);
    assert.equal(Object.keys(state.lifecycle).length, 2);
    assert.equal(state.products.length, 2);
    await updatePipeline((s) => {
      s.projects["e".repeat(24)] = {
        name: "Existing",
        projectPath: path.join(root, "projects/existing"),
        locale: "nl-NL",
      };
    }, paths);
    await syncPipeline(async () => [], paths);
    assert.equal(
      (await readPipeline(paths)).projects["e".repeat(24)].name,
      "Existing",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
