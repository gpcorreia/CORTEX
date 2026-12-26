import { test } from "node:test";
import assert from "node:assert/strict";
import { hasVerifiedHero, renderPrompt } from "../backend/services/branding.js";
import { parseVerdicts } from "../backend/services/mediaTriage.js";
import { jobPaths } from "../backend/services/mediaJobs.js";

test("a product image named hero cannot suppress the composed hero", () => {
  assert.equal(hasVerifiedHero([{ path: "content/generator/plushira-hero.webp", status: "completed" }]), false);
  assert.equal(hasVerifiedHero([{ path: "advertorial/generator/main-image.webp", status: "pending" }]), false);
});

test("only visual classification of a selected image or a completed generated hero counts", () => {
  const selected = [{ path: "content/generator/photo.webp", status: "completed" as const }];
  assert.equal(hasVerifiedHero(selected, [{ path: selected[0].path, hero: true }]), true);
  assert.equal(hasVerifiedHero(selected, [{ path: selected[0].path, hero: false }]), false);
  assert.equal(hasVerifiedHero(selected, [{ path: "content/generator/unselected.webp", hero: true }]), false);
  assert.equal(hasVerifiedHero([{ ...selected[0], generatedSource: "advertorial/generator/hero-r3.gif" }]), true);
  assert.equal(hasVerifiedHero([{ ...selected[0], status: "pending", generatedSource: "advertorial/generator/hero-r3.gif" }]), false);
});

test("the existing contact-sheet call classifies complete heroes by content", async () => {
  const prompt = await renderPrompt(jobPaths, "triage", { CONTEXT: "{}" });
  assert.match(prompt, /hero=true/);
  assert.match(prompt, /filename/i);
  const verdicts = parseVerdicts({ items: [
    { n: 1, product: true, foreignText: false, hero: false, reason: "product only" },
    { n: 2, product: true, foreignText: false, hero: true, reason: "complete composition" },
  ] }, 2);
  assert.equal(verdicts[0].hero, undefined);
  assert.equal(verdicts[1].hero, true);
});
