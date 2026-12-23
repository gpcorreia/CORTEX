import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { hideTemplateViewCounters } from "../backend/services/visualComposition.js";

test("hiding a sample view counter also hides its icon and empty capsule at different nesting depths", () => {
  for (const content of [
    '<img alt="Facebook"><div><p>3 Miljoen Views op Facebook</p></div>',
    '<div><picture><img src="/facebook-icon.webp"></picture></div><div><article><div class="element-wrapper"><p>3 Miljoen Views</p><p>op Facebook</p></div></article></div>',
    '<div><div><img data-src="https://example.test/facebook.png" src="/assets/hash"></div></div><div><div><span>3 million views</span></div></div>',
  ]) {
    const d = parseHTML(`<html><body><header><img id="logo" src="/brand.svg"><div id="capsule">${content}</div><a id="action" href="/article">Lees meer</a></header></body></html>`).document;
    hideTemplateViewCounters(d);
    assert.ok(d.querySelector('#capsule')!.closest('[data-hidden-template-sample]'));
    assert.equal(d.querySelector('#logo')!.closest('[data-hidden-template-sample]'), null);
    assert.equal(d.querySelector('#action')!.closest('[data-hidden-template-sample]'), null);
    assert.equal(d.querySelector('header')!.getAttribute('data-hidden-template-sample'), null);
  }
});

test("counter cleanup preserves editorial text, neighbouring content and unrelated images", () => {
  const d = parseHTML('<html><body><header><div id="with-photo"><img id="photo" src="/family.webp"><p>3 Miljoen Views</p></div><div id="with-copy"><p>3 million views</p><b id="brand">Gezondheidsblog</b></div></header><main data-composition-scope="source"><p id="editorial">3 million views</p></main></body></html>').document;
  hideTemplateViewCounters(d);
  for (const id of ['photo', 'brand', 'editorial']) assert.equal(d.querySelector('#' + id)!.closest('[data-hidden-template-sample]'), null);
});
