import test from "node:test";
import assert from "node:assert/strict";
import { mergeMobile, type LayoutNode } from "../backend/services/funnelishLayout.js";
import { byViewport, layoutImages } from "../backend/services/funnelishConvert.js";

const node = (html: string, width: number): LayoutNode =>
  ({ kind: "custom", eid: "7", html, style: { desktop: { width } }, children: [] }) as unknown as LayoutNode;

const editorial = (kind: LayoutNode['kind'], text: string, width: number, children: LayoutNode[] = []): LayoutNode =>
  ({kind, scope:'source', text, style:{desktop:{width}}, children});

test('editorial mobile styles follow unique content through reordered siblings and different wrappers', () => {
  const intro=editorial('paragraph','Product introduction',720);
  const summary=editorial('paragraph','Guarantee summary',720);
  const desktop=editorial('root','',1440,[editorial('section','',720,[intro,summary])]);
  const mobile=editorial('root','',390,[editorial('container','',380,[
    editorial('paragraph','Guarantee summary',370),
    editorial('box','',350,[editorial('paragraph','Product introduction',330)]),
  ])]);
  mergeMobile(desktop,mobile);
  assert.equal(intro.style.mobile?.width,330);
  assert.equal(summary.style.mobile?.width,370);
  assert.equal(desktop.children[0].style.mobile,undefined);
});

test('duplicate editorial labels with different mobile geometry are not paired by index', () => {
  const a=editorial('paragraph','Learn more',720);
  const b=editorial('paragraph','Learn more',720);
  mergeMobile(editorial('root','',1440,[a,b]),editorial('root','',390,[
    editorial('paragraph','Learn more',350),editorial('paragraph','Learn more',240),
  ]));
  assert.equal(a.style.mobile,undefined);
  assert.equal(b.style.mobile,undefined);
});

test('changed ancestor headings do not discard mobile geometry of unchanged nested groups', () => {
  const cards=(width:number,direction:string):LayoutNode=>({ ...editorial('container','',width,[
    editorial('box','',width,[editorial('paragraph','First review',width)]),
    editorial('box','',width,[editorial('paragraph','Second review',width)]),
  ]),style:{desktop:{width,direction}} });
  const desktopCards=cards(1170,'row');
  const desktop=editorial('root','',1440,[editorial('scope','',1170,[
    editorial('headline','Desktop introduction',1170),desktopCards,
  ])]);
  const mobile=editorial('root','',390,[editorial('scope','',390,[
    editorial('headline','Short mobile introduction',390),
    editorial('section','',390,[cards(370,'column')]),
  ])]);
  mergeMobile(desktop,mobile);
  assert.equal(desktop.children[0].style.mobile,undefined);
  assert.equal(desktopCards.style.mobile?.direction,'column');
  assert.equal(desktopCards.style.mobile?.width,370);
  assert.equal(desktopCards.children[0].children[0].style.mobile?.width,370);
});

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
