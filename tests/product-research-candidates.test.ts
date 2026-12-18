import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeCompetitorUrl, validateCandidatePayload } from "../backend/services/productResearchCandidates.js";
import { coachPayload } from "../backend/services/sendToCoach.js";

const product = {
  name: "Test product", competitorUrl: "https://Example.com/products/Test?utm_source=x&variant=2", summary: "Observed summary", selectionReason: "Observed reason", market: "NL", reach: { value: 125000, sourceUrl: "https://facebook.com/ads/library/1", observedAt: "2026-12-13T08:00:00Z", periodStart: null, periodEnd: null, scope: "ad", adId: null },
};

test("Ad start date validates real calendar dates and feeds Live Since independently of research date", () => {
 const parse=(adStartedOn:unknown)=>validateCandidatePayload({runId:'date-test',researchedAt:'2026-12-13T17:28:17Z',products:[{...product,adStartedOn}]}).products[0];
 const candidate=parse('2026-01-07');
 assert.equal(candidate.adStartedOn,'2026-01-07');
 assert.equal(coachPayload({id:'test',name:candidate.name,competitor_url:candidate.competitorUrl,meta_ads_library_url:null,ad_started_on:candidate.adStartedOn+'T00:00:00.000Z',reach_value:null,market:'NL',summary:'',selection_reason:''})['Live Since'],'07/01/2026');
 for(const invalid of ['2026-02-30','2026-02-29','07/01/2026','2026-12-14','2026-01-07T00:00:00Z',42])assert.throws(()=>parse(invalid),/adStartedOn/);
 assert.equal(parse('2024-02-29').adStartedOn,'2024-02-29');
 for(const unknown of [null,undefined,''])assert.equal(parse(unknown).adStartedOn,undefined);
});

test("Omitting an unknown ad start date preserves legacy normalized payloads", () => {
 const input={runId:'legacy',researchedAt:'2026-12-13T17:28:17Z',products:[product]};
 const old=validateCandidatePayload(input);
 const withNull=validateCandidatePayload({...input,products:[{...product,adStartedOn:null}]});
 assert.deepEqual(old,withNull);
 assert.equal(Object.hasOwn(old.products[0],'adStartedOn'),false);
});

test("Product Research candidate validation accepts zero products and normalizes required data", () => {
  assert.deepEqual(validateCandidatePayload({ runId: "run-1", researchedAt: "2026-12-13T08:00:00Z", products: [] }).products, []);
  const parsed = validateCandidatePayload({ runId: "run-1", researchedAt: "2026-12-13T08:00:00Z", products: [product] });
  assert.equal(parsed.products[0].reach?.value, 125000);
  assert.equal(normalizeCompetitorUrl(parsed.products[0].competitorUrl), "https://example.com/products/Test?variant=2");
});

test("Product Research candidate validation rejects more than five, invalid reach and invalid URLs", () => {
  assert.throws(() => validateCandidatePayload({ runId: "x", researchedAt: "2026-12-13T08:00:00Z", products: Array.from({ length: 6 }, () => product) }), /entre 0 e 5/);
  assert.throws(() => validateCandidatePayload({ runId: "x", researchedAt: "2026-12-13T08:00:00Z", products: [{ ...product, reach: { ...product.reach, value: -1 } }] }), /inteiro não negativo/);
  assert.throws(() => validateCandidatePayload({ runId: "x", researchedAt: "2026-12-13T08:00:00Z", products: [{ ...product, competitorUrl: "javascript:alert(1)" }] }), /URL.*válido/);
});
