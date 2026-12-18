import test from "node:test";
import assert from "node:assert/strict";
import { mergeMobile, type LayoutNode } from "../backend/services/funnelishLayout.js";
import { byViewport, layoutImages } from "../backend/services/funnelishConvert.js";

const node = (html: string, width: number): LayoutNode =>
  ({ kind: "custom", eid: "7", html, style: { desktop: { width } }, children: [] }) as unknown as LayoutNode;

test("custom code keeps its phone version: phones never get the 1440px pinned layout", () => {
  const desktop = node('<div style="display:flex">3 columns</div>', 1170);
  const merged = mergeMobile(desktop, node('<div style="display:block">stacked <img src="/x/translation/assets/aaaaaaaaaaaaaaaaaaaaaaaa"></div>', 390));
  assert.match(merged.mobileHtml!, /stacked/);
  assert.deepEqual(layoutImages(merged), ["/x/translation/assets/aaaaaaaaaaaaaaaaaaaaaaaa"]);
  const code = byViewport(merged.html!, merged.mobileHtml!);
  assert.match(code, /@media \(max-width: 767px\)\{\.fl-view-d\{display:none!important\}/);
  assert.ok(code.indexOf("3 columns") < code.indexOf("stacked"));
  // Same code on both: nothing doubled.
  assert.equal(mergeMobile(node("same", 1170), node("same", 390)).mobileHtml, undefined);
});
