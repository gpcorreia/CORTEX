import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { convertPlannerOperations, plannerPages, recordApprovedAdaptation, learnedExamplesDir, type Candidate } from "../backend/services/visualPlanner.js";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { applyVisualAdaptation } from "../backend/services/visualAdaptationPlan.js";

const candidates: Candidate[] = [
  {
    id: "s1",
    nodes: { desktop: "v10", mobile: "v11" },
    blocks: [
      { id: "b1", role: "headline", text: "Vragen?" },
      { id: "b2", role: "body", text: "Wanneer komt mijn bestelling?" },
      { id: "b3", role: "body", text: "Binnen twee dagen." },
      { id: "b9", role: "body", text: "Bestel nu", repeated: true },
    ],
    images: [],
  },
];
const catalogue = [
  { name: "faq", attributes: {}, fields: [{ field: "f1", tag: "h3", learned: "" }, { field: "f2", tag: "div", learned: "" }, { field: "f3", tag: "p", learned: "" }], images: [] },
];
const op = (fields: { field: string; blocks: string[] }[], dropped: { block: string; reason: string }[] = []) => ({
  kind: "replace" as const, sections: ["s1"], component: "faq", before: "", fields, images: [], dropped,
  reason: "Vragen en antwoorden", evidence: "Wanneer komt mijn bestelling?",
});

test("planner answer becomes the existing plan schema with source bindings", async () => {
  const out = await convertPlannerOperations(".", "content", [
    op([{ field: "f1", blocks: ["b1"] }, { field: "f2", blocks: ["b2"] }, { field: "f3", blocks: ["b3"] }], [{ block: "b9", reason: "CTA buiten het component" }]),
  ], candidates, catalogue, "https://example.com/p", "nl-NL");
  assert.deepEqual(out.operations[0].nodes, { desktop: ["v10"], mobile: ["v11"] });
  assert.deepEqual(out.operations[0].sourceFields, { f1: ["b1"], f2: ["b2"], f3: ["b3"] });
  assert.equal(out.references[out.operations[0].reference!].locale, "nl-NL");
});

test("planner answer is rejected when a block would silently disappear", async () => {
  await assert.rejects(
    convertPlannerOperations(".", "content", [op([{ field: "f1", blocks: ["b1"] }, { field: "f2", blocks: ["b2"] }])], candidates, catalogue, "", "nl-NL"),
    /sem destino/,
  );
});

test("planner answer cannot bind text from outside the replaced sections", async () => {
  await assert.rejects(
    convertPlannerOperations(".", "content", [op([{ field: "f1", blocks: ["b77"] }])], candidates, catalogue, "", "nl-NL"),
    /fora das secções/,
  );
});

test("planner adapts only the Sales Page unless configured", () => {
  delete process.env.VISUAL_PLANNER_PAGES;
  assert.deepEqual(plannerPages(), ["content"]);
  process.env.VISUAL_PLANNER_PAGES = "content,advertorial";
  assert.deepEqual(plannerPages(), ["content", "advertorial"]);
  delete process.env.VISUAL_PLANNER_PAGES;
});

test("empty source binding hides the slot and its now-empty card", async () => {
  const { document: d } = parseHTML(
    '<html><body><main><section data-visual-node="x-v10"><p data-funnel-block="b1">Vragen?</p></section></main></body></html>',
  );
  const markup =
    '<div class="faq"><div class="element-wrapper"><h3 data-component-field="f1">{{f1}}</h3></div>' +
    '<div class="card"><p data-component-field="f2">{{f2}}</p><img src="x.png"></div></div>';
  const main = d.querySelector("main")!;
  // The snapshot digest check is bypassed by giving the archive's real hash.
  const { mkdtemp, mkdir, writeFile } = await import("node:fs/promises");
  const os = await import("node:os"), path = await import("node:path"), { createHash } = await import("node:crypto");
  const archive = await mkdtemp(path.join(os.tmpdir(), "planner-"));
  await mkdir(path.join(archive, "desktop"));
  await writeFile(path.join(archive, "desktop", "snapshot.json"), "{}");
  const digest = createHash("sha256").update("{}").digest("hex");
  await applyVisualAdaptation(d, main, archive, "content", "desktop", {
    version: 1, locale: "nl-NL", captures: { "content/desktop": digest },
    pages: { content: { operations: [{ kind: "replace", nodes: { desktop: ["v10"] }, reason: "r", evidence: "e", component: "faq", sourceFields: { f1: ["b1"], f2: [] } }] } },
    references: {},
  }, { faq: { markup: { desktop: markup } } }, [{ id: "b1", kind: "html", source: "Vragen?" } as any], "Kalmera");
  assert.equal(d.querySelector('[data-component-field="f1"]')!.textContent, "Vragen?");
  assert.equal(d.querySelector(".card")!.getAttribute("data-hidden-template-sample"), "true");
});

test("approval stores the plan and review lessons as an example for the next products", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "learn-"));
  const project = path.join(root, "projects", "creme-nl-nl");
  await mkdir(path.join(project, "funil"), { recursive: true });
  assert.equal(await recordApprovedAdaptation(root, project), null);
  await writeFile(path.join(project, "funil", "visual-adaptation.json"), JSON.stringify({
    productName: "Creme", locale: "nl-NL",
    pages: { content: { operations: [{ kind: "replace", component: "faq", nodes: { desktop: ["v1"] }, sourceFields: { f1: ["b1"] }, reason: "FAQ" }] } },
    references: { r: { components: { faq: { fields: { f1: "<b>Vragen</b>" }, images: {} } } } },
  }));
  await writeFile(path.join(project, "funil", "lessons.json"), JSON.stringify([{ page: "content", text: "FAQ past." }, { text: " " }]));
  const file = await recordApprovedAdaptation(root, project);
  assert.equal(file, path.join(learnedExamplesDir(root), "creme-nl-nl.json"));
  const example = JSON.parse(await readFile(file!, "utf8"));
  assert.deepEqual(example.operations, [{ page: "content", kind: "replace", component: "faq", regions: 1, reason: "FAQ" }]);
  assert.deepEqual(example.components.faq.fields, { f1: "Vragen" });
  assert.deepEqual(example.sourceBound, ["faq"]);
  assert.deepEqual(example.lessons, [{ page: "content", text: "FAQ past." }]);
});
