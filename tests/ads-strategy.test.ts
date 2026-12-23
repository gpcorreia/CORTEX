import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAdsStrategy, serializeAdsStrategy, matchAdsImages } from "../backend/services/adsStrategy.js";

const block = (ids = "1", text = "First paragraph.\n\n#fungi 🌿\n\nTweede alinea.") =>
  `# ${ids}\nCTA: Learn More\nH: Heading\nPT:\n${text}\nEND_AD`;

test("single ad preserves multilingual paragraphs, hashtags, emoji and whitespace", () => {
  const source = block("1", "English.\n\n# 2026\n#hashtags 🌿\n Nederlands.  \n");
  const result = parseAdsStrategy(source);
  assert.equal(result.length, 1);
  assert.equal(result[0].primaryText, "English.\n\n# 2026\n#hashtags 🌿\n Nederlands.  \n");
  assert.deepEqual(parseAdsStrategy(serializeAdsStrategy(result)), result);
});

test("shared blocks and unordered IDs retain their grouping without duplicate translation inputs", () => {
  const result = parseAdsStrategy(block("8, 2,3, 5") + "\n\n" + block("1"));
  assert.equal(result.length, 2);
  assert.deepEqual(result[0].ids, [8,2,3,5]);
  assert.deepEqual(parseAdsStrategy("\uFEFF"+block().replace(/\n/g,"\r\n")),parseAdsStrategy(block()));
});

test("reject duplicate IDs, missing fields, unsupported CTAs and missing END_AD", () => {
  assert.throws(() => parseAdsStrategy(block().replace("END_AD", "") + "\n" + block("2")), /END_AD/);
  for (const source of [block("1,1"), block()+"\n"+block(),block().replace("H: Heading\n", ""),block().replace("CTA: Learn More", "CTA: Unknown"),block().replace("PT:\n", ""),block().replace("END_AD", ""),block("0"),block("9007199254740992"),""]) {
    assert.throws(() => parseAdsStrategy(source));
  }
});

test("supported CTA values tolerate case and spacing while retaining canonical Meta values", () => {
  for (const [source, expected] of [
    ["Learn more", "Learn More"], ["learn more", "Learn More"],
    ["LEARN MORE", "Learn More"], ["Learn   More", "Learn More"],
    ["shop now", "Shop Now"], ["SHOP NOW", "Shop Now"],
  ]) {
    const parsed = parseAdsStrategy(block().replace("CTA: Learn More", "CTA: " + source));
    assert.equal(parsed[0].cta, expected);
    assert.equal(parsed[0].primaryText, parseAdsStrategy(block())[0].primaryText);
    assert.deepEqual(parseAdsStrategy(serializeAdsStrategy(parsed)), parsed);
  }
  assert.throws(() => parseAdsStrategy(block().replace("Learn More", "Buy Now")), /CTA/);
});

test("empty Primary Text is optional and round trips without invented copy", () => {
  for (const text of ["", " ", "\n\n"]) {
    const parsed = parseAdsStrategy(block("1", text));
    assert.equal(parsed[0].primaryText, "");
    assert.deepEqual(parseAdsStrategy(serializeAdsStrategy(parsed)), parsed);
  }
});

test("dynamic image matches report missing and unrelated files without touching originals", () => {
  const result = matchAdsImages(parseAdsStrategy(block("1,8,12")), ["1.jpg","8.webp","20.png","notes.txt"]);
  assert.deepEqual(result.missing,[12]);
  assert.deepEqual(result.unmatched,[20]);
  assert.equal(result.images.get(8), "8.webp");
  const invalid=matchAdsImages(parseAdsStrategy(block()),["1.jpg","01.webp","invalid.png","0.gif"]);
  assert.equal(invalid.errors.length,3);
});

test("blank field separators and inline PT preserve all primary text", () => {
  const text = "Eerste alinea.\n\nTweede alinea.\n#hashtag";
  const source = `# 1,2\n\nCTA:Learn More\n\nH:Headline\n\nPT:${text}\nEND_AD`;
  const parsed = parseAdsStrategy(source);
  assert.equal(parsed[0].primaryText, text);
  assert.deepEqual(parseAdsStrategy(serializeAdsStrategy(parsed)), parsed);
  assert.throws(() => parseAdsStrategy(source.replace('END_AD', '') + '\n# 3\n\nCTA: Learn More\nH: Other\nPT: Text\nEND_AD'), /END_AD/);
});

test("an empty H: is allowed like an empty PT:, but the marker stays required", () => {
  const [block] = parseAdsStrategy("# 7\nCTA: Learn More\nH:\nPT:Body only\nEND_AD\n");
  assert.equal(block.headline, "");
  assert.equal(block.primaryText, "Body only");
  assert.deepEqual(parseAdsStrategy(serializeAdsStrategy([block])), [block]);
  assert.throws(() => parseAdsStrategy("# 7\nCTA: Learn More\nPT:Body only\nEND_AD\n"), /marcador H: em falta/);
});
