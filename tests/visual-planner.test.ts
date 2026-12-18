import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { convertPlannerOperations, plannerPages, recordApprovedAdaptation, learnedExamplesDir, adaptationCandidates, plannerEnabled, type Candidate } from "../backend/services/visualPlanner.js";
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

test("the planner runs by default and can be switched off", () => {
  const before = process.env.VISUAL_PLANNER;
  delete process.env.VISUAL_PLANNER;
  assert.equal(plannerEnabled(), true);
  process.env.VISUAL_PLANNER = "0";
  assert.equal(plannerEnabled(), false);
  if (before === undefined) delete process.env.VISUAL_PLANNER; else process.env.VISUAL_PLANNER = before;
});

test("sections whose desktop and mobile differ by a button or by table vs cards still reach the planner, on shared blocks", () => {
  // safe-scissor (2026-12-16): a desktop-only CTA and a desktop <table> shown as mobile cards.
  const p = (id: string, t: string) => `<p data-funnel-block="${id}">${t}</p>`;
  const html = `<html><body>
    <div data-visual-layout="desktop"><div data-composition-scope="s">
      <section data-visual-node="a-v1">${p("b1", "Know it works")}${p("b2", "Try it with the test glass")}${p("b3", "You feel it trigger")}<a data-funnel-block="b4">Get yours now</a></section>
      <div data-visual-node="a-v2"><table data-visual-node="a-v3"><tr><td>${p("b10", "Breaks glass")}</td></tr><tr><td>${p("b11", "Works underwater")}</td></tr><tr><td>${p("b12", "Child-safe")}</td></tr><tr><td>${p("b13", "Feature")}</td></tr></table></div>
    </div></div>
    <div data-visual-layout="mobile"><div data-composition-scope="s">
      <section data-visual-node="b-v1">${p("b1", "Know it works")}${p("b2", "Try it with the test glass")}${p("b3", "You feel it trigger")}</section>
      <div data-visual-node="b-v2"><div data-visual-node="b-v9">${p("b10", "Breaks glass")}${p("b11", "Works underwater")}${p("b12", "Child-safe")}</div></div>
    </div></div></body></html>`;
  const blocks = ["b1", "b2", "b3", "b4", "b10", "b11", "b12", "b13"].map((id) => ({ id, source: id, kind: "html" as const, section: "x" }));
  const found = adaptationCandidates({ html, blocks, media: [], url: "", title: "", language: "", css: "", limitations: [] } as any, { blocks } as any);
  const intro = found.find((c) => c.nodes.desktop === "v1")!;
  assert.deepEqual(intro.nodes, { desktop: "v1", mobile: "v1" });
  assert.deepEqual(intro.blocks.map((b) => b.id).sort(), ["b1", "b2", "b3"], "the desktop-only button is not offered");
  const table = found.find((c) => c.blocks.some((b) => b.id === "b10"))!;
  assert.deepEqual(table.nodes, { desktop: "v2", mobile: "v2" }, "desktop table paired with the mobile cards through their shared wrapper");
  assert.deepEqual(table.blocks.map((b) => b.id).sort(), ["b10", "b11", "b12"]);
});
