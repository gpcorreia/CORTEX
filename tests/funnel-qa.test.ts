import test from "node:test";
import assert from "node:assert/strict";
import { configQaNotes, expiredDeadlines, translationQaNotes } from "../backend/services/funnelQa.js";

// Lines taken from the hand-built Inhalis funnel (17/12/2026), where these errors were found.
const pages = [
  {
    page: "advertorial",
    blocks: [
      { id: "c1", source: "Honest question: does it really work within 2–3 minutes, or is it just another marketing gimmick?", translation: "Honest question: does it really work within 2–3 minutes, or is it just another marketing gimmick?" },
      { id: "q1", source: "— Dr Sarah Mitchell, British Journal of Urology", translation: "— Dr. Sarah Mitchell, British Journal of Urology" },
      { id: "a1", source: "By Dr Sarah Mitchell, Men's Health Medical Correspondent", translation: "Door Dr. Sarah de Vries, medisch correspondent van Men's Health" },
      { id: "s1", source: "“I used the little blue pills for years and dealt with all the side effects. With InhaleBoost™, I feel the effects within minutes. I no longer have to plan everything in advance. My wife has even noticed that I'm much more relaxed.”", translation: "“Discreet en makkelijk in gebruik. Ik ben er tevreden mee.”" },
    ],
  },
  {
    page: "content",
    blocks: [
      { id: "u4", source: "Recommended by 240 sexual health specialists in the UK", translation: "Vertrouwd door 240 Britse specialisten" },
      { id: "t2", source: "- David Thompson, 57", translation: "- Daan Thompson, 57" },
      { id: "ok", source: "No awkward waiting and no need to plan ahead", translation: "Geen wachttijd. Geen planning." },
      { id: "br", source: "InhaleBoost works in 2 minutes", translation: "InhaleBoost werkt in 2 minuten" },
    ],
  },
];

test("translation QA flags the Inhalis mistakes and leaves correct lines alone", () => {
  const notes = translationQaNotes({ locale: "nl-NL", pages, keep: ["Inhalis"], sourceBrand: "InhaleBoost" });
  const about = (id: string) => notes.filter((n) => n.includes(`bloco ${id}:`));
  assert.match(about("c1").join(), /por traduzir \(inglês\)/);
  assert.match(about("q1").join(), /Mitchell/);
  assert.match(about("q1").join(), /Reino Unido/);
  assert.equal(about("a1").length, 0, "the localised author is fine");
  assert.match(about("s1").join(), /cortado nem suavizado/);
  assert.match(about("u4").join(), /Britse/);
  assert.match(about("t2").join(), /Thompson/);
  assert.equal(about("ok").length, 0);
  assert.match(about("br").join(), /marca do concorrente/);
});

test("an English market keeps its own country", () => {
  const notes = translationQaNotes({ locale: "en-GB", pages: [{ page: "content", blocks: [{ id: "x", source: "Recommended in the UK", translation: "Recommended in the UK" }] }] });
  assert.equal(notes.filter((n) => n.includes("Reino Unido")).length, 0);
});

test("section 5 QA: expired fixed countdown and images outside Funnelish", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  assert.deepEqual(expiredDeadlines('const deadline = new Date("2026-12-11T23:59:59+01:00").getTime();', now), ["2026-12-11T23:59:59+01:00"]);
  assert.deepEqual(expiredDeadlines('new Date("2027-01-01T00:00:00Z")', now), []);
  const config = { editor: { content: { children: [
    { style: { desktop: { html: '<script>const d = new Date("2026-12-11T23:59:59+01:00");</script>' } } },
    { style: { desktop: { html: '<script>const r=[{avatar:"https://randomuser.me/api/portraits/men/83.jpg"}]</script><img src="https://img.funnelish.com/1/0/a.webp">' } } },
    { style: { desktop: { image: "https://img.funnelish.com/113091/0/x.webp" } } },
  ] } } };
  const notes = configQaNotes(config, now);
  assert.equal(notes.length, 2);
  assert.match(notes.join(), /2026-12-11/);
  assert.match(notes.join(), /randomuser\.me/);
});
