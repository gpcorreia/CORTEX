import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { applyDynamicDates, captureDate, datesAsOf, dynamicDateScript, withoutDynamicDate } from "../backend/services/dynamicDate.js";
import { convertPage, walkConfig, type NativeConfig } from "../backend/services/funnelishConvert.js";

// Ear Cleaner / Aurelo 2026-12-24: "maar alleen tot en met 22 december 2026!" was the
// competitor's "today" (class date-aujourd-hui), frozen on the download day.
const page = `<html><body><p>Door Michelle D. | 22 juni 2025</p><p>Nieuwe klanten krijgen <strong>50% korting</strong> – maar alleen tot en met <a class="date-aujourd-hui">22 december 2026</a>!</p></body></html>`;
const captured = captureDate("/x/original-captures/competitor-1/advertorial/2026-12-22T18-04-42-089Z-2b89ae59");

test("the capture day in the page language becomes the visitor's date; other dates stay (browser)", async () => {
  assert.equal(captured?.toISOString(), "2026-12-22T18:04:42.000Z");
  const { html, dates } = applyDynamicDates(page, "nl-NL", captured);
  assert.deepEqual(dates, ["22 december 2026"]);
  assert.ok(dynamicDateScript(html));
  assert.equal(applyDynamicDates(html, "nl-NL", captured).html.match(/data-dynamic-date-script/g)?.length, 1, "re-running does not stack scripts");
  assert.doesNotMatch(withoutDynamicDate(html), /<script/);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const p = await browser.newPage();
    await p.setContent(html);
    const today = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
    const text = await p.evaluate(() => document.body.innerText);
    assert.match(text, new RegExp("tot en met " + today + "!"));
    assert.match(text, /22 juni 2025/, "a review date is not touched");
  } finally { await browser.close(); }
});

test("the approved page keeps forbidding scripts except ours (CSP hash, browser)", async () => {
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'">`;
  const { html } = applyDynamicDates(page.replace("<body>", "<head>" + csp + "</head><body><script>document.title='intruder'</script>"), "nl-NL", captured);
  assert.match(html, /script-src 'sha256-/);
  assert.match(withoutDynamicDate(html), /script-src 'none'/);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const p = await browser.newPage();
    await p.route("http://local.test/", (r) => r.fulfill({ body: html, contentType: "text/html" }));
    await p.goto("http://local.test/");
    const today = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
    assert.match(await p.evaluate(() => document.body.innerText), new RegExp("tot en met " + today));
    assert.notEqual(await p.title(), "intruder", "other scripts stay blocked");
  } finally { await browser.close(); }
});

test("the local review (scripts blocked) is served with the date of the request", () => {
  const { html } = applyDynamicDates(page, "nl-NL", captured);
  const served = datesAsOf(html, new Date("2027-01-05T10:00:00Z"));
  assert.match(served, /tot en met <a class="date-aujourd-hui">5 januari 2027<\/a>/);
  assert.match(served, /22 juni 2025/);
  assert.ok(dynamicDateScript(served)?.includes('"22 december 2026"'), "the script keeps the frozen text it looks for");
  assert.equal(datesAsOf("<p>x</p>"), "<p>x</p>");
});

test("a page without a frozen date is left as it is", () => {
  const html = "<html><body><p>Geen datum hier.</p></body></html>";
  assert.deepEqual(applyDynamicDates(html, "nl-NL", captured), { html, dates: [] });
});

test("section 5 keeps our date script in a custom-code block", () => {
  const node = (type: string, id: number, extra: any = {}) => ({ id, type, parent: 0, content: "", selected: false, cssClasses: [], parent_states: { default: { states: { default: { data: { cssId: "" }, style: { responsive: {}, mobile: {}, tablet: {}, desktop: {} } } } } }, ...extra });
  const target = { editor: { content: { id: "root", children: [] } }, page: { style: { desktop: {} } }, mode: "funnel_page", editor_version: "2.0", struct_version: "responsive" } as unknown as NativeConfig;
  const s = { desktop: { fontSize: 18, fontFamily: "Poppins", color: "#303030", textAlign: "left", padding: { top: 0, right: 0, bottom: 0, left: 0 }, margin: { top: 0, right: 0, bottom: 0, left: 0 }, width: 800 } } as any;
  const layout = { kind: "root", style: s, children: [{ kind: "paragraph", scope: "source", text: "Tot 22 december 2026", html: "<p>Tot 22 december 2026</p>", style: s, children: [] }] } as any;
  const script = dynamicDateScript(applyDynamicDates(page, "nl-NL", captured).html)!;
  const { config } = convertPage(target, layout, { asset: () => null, pageScript: script });
  const codes: string[] = [];
  walkConfig(config.editor.content, (n) => { const h = n.parent_states?.default?.states?.default?.style?.desktop?.html; if (n.type === "custom" && h) codes.push(h); });
  assert.deepEqual(codes, [script]);
  void node;
});
