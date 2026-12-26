import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright";
import { decodeConfig, encodeConfig } from "../backend/services/funnelishApi.js";
import { convertPage, configTexts, layoutImages, walkConfig, responsiveInline, type NativeConfig } from "../backend/services/funnelishConvert.js";
import { extractPageLayout, type LayoutNode, type LayoutStyle } from "../backend/services/funnelishLayout.js";
import { revisionPreview, verifyNativeSlotGeometry } from "../backend/services/funnelishSave.js";

const st = (n: any) => n.parent_states.default.states.default;
const node = (type: string, id: number, extra: any = {}, desktop: any = {}) => ({
  id, type, parent: 0, content: "", selected: false, cssClasses: [],
  parent_states: { default: { states: { default: { data: { cssId: "" }, style: { responsive: {}, mobile: {}, tablet: {}, desktop } } } } },
  ...extra,
});
function target(): NativeConfig {
  const para = node("paragraph", 11, { content: "<p>Template text</p>" }, { font: { fontSize: 18 } });
  const img = node("image", 12, {}, { image: "https://img.funnelish.com/1/old.webp", size: { width: null, height: null } });
  const btn = node("button", 13, {}, { content: "Buy", subHeadline: "Ends tonight", backgroundColor: "#353535" });
  st(btn).interaction = { onClick: [{ url: "", target: "_blank", action: "next-step" }] };
  const placeholder = node("paragraph", 14, { content: "<p>Comment placeholder</p>" });
  const sample = node("paragraph", 15, { content: "<p>Long Testimonial sample</p>" });
  const row = node("row", 2, { children: [{ width: 75, children: [para, img, placeholder] }, { width: 25, children: [btn, sample] }] }, { cols: "two" });
  const section = node("section", 1, { children: [row] }, { width: "full" });
  delete (section as any).parent;
  return { editor: { content: { id: "root", children: [section] } }, page: { style: { desktop: { backgroundColor: "#fff" } } }, mode: "funnel_page", editor_version: "2.0", struct_version: "responsive" };
}
const style = (s: Partial<LayoutStyle> = {}): { desktop: LayoutStyle; mobile: LayoutStyle } => ({
  desktop: { fontSize: 18, fontFamily: "Poppins", color: "#303030", textAlign: "left", padding: { top: 0, right: 0, bottom: 0, left: 0 }, margin: { top: 0, right: 0, bottom: 0, left: 0 }, width: 800, slotWidth: 800, ...s },
  mobile: { fontFamily: "Poppins", color: "#303030", textAlign: "left", padding: { top: 0, right: 0, bottom: 0, left: 0 }, margin: { top: 0, right: 0, bottom: 0, left: 0 }, width: 370, slotWidth: 370, ...s, fontSize: 16 },
});
const L = (kind: LayoutNode["kind"], extra: Partial<LayoutNode> = {}): LayoutNode => ({ kind, style: style(), children: [], ...extra });
const ASSET = "/api/workflows/aaaaaaaaaaaaaaaaaaaaaaaa/translation/assets/";

function layout(): LayoutNode {
  const scope = "source-advertorial-desktop";
  const competitorRow = L("row", {
    scope, eid: "11", // collides with a template id on purpose
    widths: [40, 60],
    style: style({ maxWidth: 850 }),
    children: [
      L("column", { scope, children: [L("image", { scope, eid: "901", img: { src: ASSET + "b".repeat(24), alt: "", width: 300, height: 200, naturalWidth: 300, naturalHeight: 200 }, originalHref: "#next-step", style: style({ slotWidth: 320 }) })] }),
      L("column", { scope, children: [
        L("headline", { scope, eid: "902", html: "<h2>Approved headline</h2>", text: "Approved headline", style: style({ fontSize: 26, fontWeight: 700 }) }),
        L("container", { scope, eid: "903", widths: [50, 50], visualOrder: [1, 0], style: style({ direction: "row" }), children: [
          L("box", { scope, children: [L("paragraph", { scope, eid: "904", html: `<p>Second in DOM <img src="${ASSET + "c".repeat(24)}"></p>`, text: "Second in DOM" })] }),
          L("box", { scope, children: [L("image", { scope, eid: "905", img: { src: ASSET + "d".repeat(24), alt: "icon", width: 119, height: 24, naturalWidth: 50, naturalHeight: 50, fit: "contain" } })] }),
        ] }),
        L("buttonV2", { scope, eid: "906", html: '<div class="btn-headline"><p>Shop now</p></div>', text: "Shop now", originalHref: "https://example.com/x", style: style({ width: 800, slotWidth: 800 }) }),
        L("paragraph", { scope, eid: "907", sample: true, html: "<p>hidden sample</p>", text: "hidden sample" }),
        L("image", { scope, eid: "908", img: { src: ASSET + "e".repeat(24), alt: "", width: 400, height: 300 } }),
        // The competitor's checkout button: section 4 sent it to our next page.
        L("buttonV2", { scope, eid: "909", html: '<div class="btn-headline"><p>Bestel nu</p></div>', text: "Bestel nu", href: "/api/workflows/0123/translation/preview/1/checkout", originalHref: "https://competitor.example/checkout-page-1", style: style({ width: 800, slotWidth: 800 }) }),
      ] }),
    ],
  });
  return L("root", { children: [L("section", { eid: "1", children: [L("row", { eid: "2", widths: [75, 25], children: [
    L("column", { children: [
      L("paragraph", { eid: "11", html: "<p>Approved intro</p>", text: "Approved intro" }),
      L("image", { eid: "12", img: { src: ASSET + "a".repeat(24), alt: "hero", width: 800, height: 500 } }),
      L("scope", { scope, children: [L("section", { scope, eid: "900", style: style({ backgroundColor: "#f5f5f5" }), children: [competitorRow] })] }),
    ] }),
    L("column", { children: [
      L("button", { eid: "13", text: "Bestel nu", subtitle: "", style: style({ backgroundColor: "#173551" }) }),
      L("paragraph", { eid: "15", sample: true, html: "<p>Long Testimonial sample</p>", text: "Long Testimonial sample" }),
    ] }),
  ] })] })] });
}
const assetMap = (src: string) => (src.endsWith("e".repeat(24)) ? null : "https://images.funnelish.com/113091/0/" + src.slice(-6) + ".webp");

test('empty generated wrapper chains disappear while native slots and explicit spacers remain', () => {
  const empty = L('container', { scope:'source', children:[L('box', {children:[L('container', { scope:'source' })]})] });
  const intoSection = (child: LayoutNode) => L('section', { scope:'source', children:[L('row', {children:[L('column', {children:[child]})]})] });
  const retained=L('paragraph',{scope:'source',text:'Approved copy',html:'<p>Approved copy</p>'});
  const source=layout();
  source.children.push(intoSection(empty),intoSection(L('spacer',{scope:'source'})),intoSection(retained));
  const {config}=convertPage(target(),source,{asset:assetMap});
  const sections=config.editor.content.children;
  assert.equal(sections.length,3);
  assert.equal(sections[0].id,1);
  assert.match(JSON.stringify(sections[1]),/"type":"spacer"/);
  assert.match(JSON.stringify(sections[2]),/Approved copy/);
});

test('responsive typography remains editable and the verified preview is pinned by revision', () => {
  const paragraph=L('paragraph',{scope:'source',text:'Proof',html:'<p>Proof</p>',style:{
    desktop:{fontWeight:700,fontStyle:'normal',letterSpacing:1},
    mobile:{fontWeight:400,fontStyle:'italic',letterSpacing:0,textAlign:'end'},
  }});
  const {config}=convertPage(target(),L('root',{children:[paragraph]}),{asset:assetMap});
  let style:any;
  walkConfig(config.editor.content,n=>{if(n.type==='paragraph')style=st(n).style;});
  assert.equal(style.desktop.font.fontStyling.bold,true);
  assert.deepEqual(style.mobile.font.fontStyling,{bold:false,italic:true});
  assert.equal(style.mobile.font.textAlign,'right');
  assert.equal(style.mobile.letterSpacing.number,0);
  assert.equal(revisionPreview('https://store.example/sales?preview=12&revision=latest','fixed-revision'),
    'https://store.example/sales?preview=12&revision=fixed-revision');
});

test('a failed upload of the approved hero cannot silently retain the template image', () => {
  const config=target();
  config.editor.content.children[0].children[0].children[0].children.push(
    node('imageSlider',16,{content:{slides:[{id:2,img:'https://images.funnelish.com/template.png'}]}}));
  const tree=layout();
  tree.children[0].children[0].children[0].children.push(L('imageSlider',{
    eid:'16',slides:[ASSET+'b'.repeat(24)],requiredProductImage:true,
  }));
  assert.throws(()=>convertPage(config,tree,{asset:()=>null}),/imagem principal aprovada/);
  const result=convertPage(config,tree,{asset:()=> 'https://images.funnelish.com/hero.gif'});
  let slide='';walkConfig(result.config.editor.content,n=>{if(n.type==='imageSlider')slide=n.content.slides[0].img;});
  assert.equal(slide,'https://images.funnelish.com/hero.gif');
});

test('a proof line placed before the feature is kept as a separate editable paragraph', async () => {
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage();
    const markup='<html><body><main><p data-composed-feature-lead>Rating <strong>4.7</strong> from customers</p><div data-composition-scope="source"><h2>Feature title</h2><p>Feature body</p></div></main></body></html>';
    const {desktop}=await extractPageLayout(page,markup);
    const {config}=convertPage(target(),desktop,{asset:assetMap});
    const texts=configTexts(config);
    assert.match(texts.join(' | '),/Rating 4\.7 from customers.*Feature title.*Feature body/);
    assert.ok(texts.some(value=>value==='Rating 4.7 from customers'));
  } finally {await browser.close();}
});

test('comparison tables retain status icons and columns in native and accessible grid markup', async () => {
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const icon='<svg viewBox="0 0 24 24" style="width:22px;height:22px" role="img" aria-label="Included"><path d="M5 12l5 5L19 7"/></svg>';
  try {
    for (const table of [
      `<table><thead><tr><th>Criteria</th><th>Ours</th></tr></thead><tbody><tr><td>Coverage</td><td>${icon}</td></tr></tbody></table>`,
      `<div role="table"><div role="row" style="display:grid;grid-template-columns:2fr 1fr"><strong role="columnheader">Criteria</strong><strong role="columnheader">Ours</strong></div><div role="row" style="display:grid;grid-template-columns:2fr 1fr"><span role="cell">Coverage</span><span role="cell">${icon}</span></div></div>`,
    ]){
      const page=await browser.newPage();
      const {desktop}=await extractPageLayout(page,`<html><body><main data-composition-scope="source"><div>${table}</div></main></body></html>`);
      const {config}=convertPage(target(),desktop,{asset:assetMap});
      let html='';walkConfig(config.editor.content,n=>{if(n.type==='custom')html+=st(n).style.desktop.html;});
      assert.match(html,/Coverage/);assert.match(html,/<svg\b/);assert.match(html,/<path\b/);
      assert.match(html,/<table\b|role="table"/);assert.doesNotMatch(html,/fl-stack/);
      await page.close();
    }
  }finally{await browser.close();}
});

test("sections preserve library blocks beside native rows in approved order", () => {
  const paragraph = (value: string) => L('paragraph', { scope: 'source', html: `<p>${value}</p>`, text: value });
  const row = (value: string) => L('row', { children: [L('column', { children: [paragraph(value)] })] });
  const source = L('root', { children: [L('section', { scope: 'source', children: [
    row('Before reviews'),
    L('section', { scope: 'source', children: [paragraph('Review title'), paragraph('Sabrina'), paragraph('Approved review body')] }),
    row('After reviews'),
  ] })] });
  const { config } = convertPage(target(), source, { asset: assetMap });
  const texts = configTexts(config).join(' | ');
  assert.match(texts, /Before reviews.*Review title.*Sabrina.*Approved review body.*After reviews/);
});

test("config compression is base64 of gzip of the editor JSON, both ways", () => {
  const config = target();
  const encoded = encodeConfig(config);
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(encoded, "base64")).toString("utf8")), config);
  assert.deepEqual(decodeConfig(encoded), config);
});

test("template nodes keep their native structure and take the approved fields", () => {
  const before = target();
  const { config, report } = convertPage(before, layout(), { asset: assetMap });
  const byId = new Map<string, any>();
  walkConfig(config.editor.content, (n) => n.id !== undefined && n.type && byId.set(String(n.id), n));
  assert.equal(byId.get("11").content, "<p>Approved intro</p>");
  assert.equal(st(byId.get("12")).style.desktop.image, "https://images.funnelish.com/113091/0/aaaaaa.webp");
  const btn = st(byId.get("13"));
  assert.equal(btn.style.desktop.content, "Bestel nu");
  assert.equal(btn.style.desktop.subHeadline, "");
  assert.equal(btn.style.desktop.backgroundColor, "#173551");
  assert.deepEqual(btn.interaction.onClick, [{ url: "", target: "_blank", action: "next-step" }], "native action kept");
  assert.equal(st(byId.get("15")).style.desktop.visible, false, "sample hidden by the composition stays hidden");
  assert.ok(!byId.has("14"), "template placeholder replaced by approved content is removed");
  assert.deepEqual(report.removed, [14]);
  assert.equal(config.page.style.desktop.backgroundColor, "#fff", "page settings preserved");
  assert.equal(st(before.editor.content.children[0].children[0].children[0].children[0]).style.desktop.font.fontSize, 18, "input not mutated");
  assert.equal((before.editor.content.children[0].children[0].children[0].children[0] as any).content, "<p>Template text</p>");
});

test("approved competitor content becomes native, editable components", () => {
  const { config, report } = convertPage(target(), layout(), { asset: assetMap });
  const all: any[] = [];
  const ids = new Set<string>();
  walkConfig(config.editor.content, (n) => {
    if (n.id === undefined || !n.type) return;
    assert.ok(!ids.has(String(n.id)), "unique id " + n.id);
    ids.add(String(n.id));
    all.push(n);
  });
  const col = config.editor.content.children[0].children[0].children[0].children;
  const wrap = col[2];
  assert.equal(wrap.type, "container", "competitor section inside a column becomes a container");
  assert.equal(st(wrap).style.desktop.backgroundColor, "#f5f5f5");
  const rowC = wrap.children[0].children[0];
  assert.equal(rowC.type, "container");
  assert.deepEqual(rowC.children.map((s: any) => s.width), ["40", "60"]);
  // The editor pairs phone widths with these slots by index (without it phones kept 48%).
  assert.deepEqual(rowC.children.map((s: any) => s.index), [0, 1]);
  assert.equal(st(rowC).style.mobile.orientation, "column");
  // The editor only reads the phone widths when the style marks children as responsive.
  assert.deepEqual(st(rowC).style.mobile.children.map((s: any) => s.width), [100, 100]);
  assert.equal(st(rowC).style.responsive?.children, true);
  assert.notEqual(String(rowC.id), "11", "colliding competitor ids get fresh ids");
  const [left, right] = rowC.children.map((s: any) => s.children);
  assert.equal(left[0].type, "image");
  assert.deepEqual(st(left[0]).interaction.onClick, [{ url: "", target: "_blank", action: "next-step" }]);
  assert.equal(right[0].type, "headline");
  assert.equal(right[0].content, "<h2>Approved headline</h2>");
  assert.equal(st(right[0]).style.desktop.font.fontStyling.bold, true);
  assert.equal(st(right[0]).style.mobile.font.fontSize, 16);
  const inner = right[1];
  assert.equal(inner.children[0].children[0].type, "image", "visual order applied to new containers");
  const icon = st(inner.children[0].children[0]).style.desktop;
  assert.deepEqual(icon.size, { width: null, height: 24 });
  assert.equal(icon.fitImage, "contain");
  assert.match(inner.children[1].children[0].content, /https:\/\/images\.funnelish\.com\/113091\/0\/cccccc\.webp/, "assets inside HTML are rewritten");
  assert.equal(right[2].type, "buttonV2");
  assert.equal(right[2].content, "<p>Shop now</p>");
  assert.deepEqual(st(right[2]).interaction.onClick, [{ url: "https://example.com/x", target: "_blank", action: "goto-url" }]);
  assert.equal(st(right[2]).style.desktop.align, "stretch");
  assert.ok(!all.some((n) => /hidden sample/.test(n.content ?? "")), "hidden samples are not created");
  const placeholder = right[3];
  assert.equal(st(placeholder).style.desktop.image, "", "unreachable image: empty component");
  assert.equal(st(placeholder).style.desktop.size.height, 300, "with the approved geometry");
  assert.equal(report.placeholders.length, 1);
  assert.deepEqual(st(right[4]).interaction.onClick, [{ url: "", target: "_blank", action: "next-step" }], "never the competitor's checkout URL");
  assert.ok(report.created >= 8);
});

test("html and config come from one composition: every approved text is in the config", () => {
  const l = layout();
  const { config } = convertPage(target(), l, { asset: assetMap });
  const texts = configTexts(config).join(" | ");
  const want: string[] = [];
  const walk = (n: LayoutNode) => {
    if (n.text && !n.sample && ["paragraph", "headline", "button", "buttonV2"].includes(n.kind)) want.push(n.text);
    n.children.forEach(walk);
  };
  walk(l);
  for (const t of want) assert.ok(texts.includes(t), "texto em falta: " + t);
  assert.equal(layoutImages(l).length, 5);
});

test("approved page markup is read with its computed look (browser)", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    const html = `<!doctype html><html><head><style>
      [data-visual-layout="mobile"]{display:none}@media(max-width:767px){[data-visual-layout="desktop"]{display:none}[data-visual-layout="mobile"]{display:block}}
      .el-21 h2{font-size:26px!important}.cbox-2{order:2}.cbox-1{order:1}
    </style></head><body>${["desktop", "mobile"].map((v) => `<div data-visual-layout="${v}">
      <section class="section el-1" data-eid="1"><div class="section_row el-2" data-eid="2"><div class="row-column" style="width:100%">
        <div class="element-wrapper" data-eid="21"><div class="el-21"><div class="headline"><div class="headline-inner"><h2 style="font-size:35px">Titel</h2></div></div></div></div>
        <div class="element-wrapper" data-eid="22"><div class="el-22"><div class="paragraph"><div class="paragraph-inner"><p><strong style="font-weight:400">Gewoon</strong> en <strong>vet</strong></p></div></div></div></div>
        <div class="element-wrapper" data-eid="23"><div class="container-wrapper"><div class="container el-23" style="display:flex">
          <div class="container-box cbox-2" style="width:50%"><div class="element-wrapper" data-eid="24"><div class="el-24 img"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" data-src="/x/a.png"></div></div></div>
          <div class="container-box cbox-1" style="width:50%"><div class="element-wrapper" data-eid="25" data-hidden-template-sample="true" style="display:none"><div class="el-25"><div class="paragraph"><div class="paragraph-inner"><p>Sample</p></div></div></div></div></div>
        </div></div></div>
      </div></div></section></div>`).join("")}</body></html>`;
    const { desktop } = await extractPageLayout(page, html);
    const col = desktop.children[0].children[0].children[0];
    const [h, p, c] = col.children;
    assert.equal(h.kind, "headline");
    assert.match(h.html!, /font-size: 26px/, "inline size pinned to the approved (computed) value");
    assert.equal(h.style.desktop.fontSize, 26);
    assert.equal(p.html, "<p>Gewoon en <strong>vet</strong></p>", "bold tags that are not bold are unwrapped");
    assert.equal(c.kind, "container");
    assert.deepEqual(c.visualOrder, [1, 0]);
    assert.equal(c.children[0].children[0].img?.src, "/x/a.png", "lazy image source");
    assert.equal(c.children[1].children[0].sample, true);
    assert.ok(h.style.mobile, "mobile styles merged");
  } finally {
    await browser.close();
  }
});

test("custom code keeps working on phones: frozen desktop margins and widths are made responsive", () => {
  // safe-scissor advertorial (2026-12-16): full-bleed margin frozen as -281.25px,
  // "margin: 0 auto" frozen as equal pixels, a 896px container and a 896x504 photo.
  const html = `<div style="display:block;margin:0px 0px 0px -281.25px"><div style="margin:0px 281.25px;max-width:944px"><img style="display:block;max-width:100%;width:896px;height:504px"><p style="margin:0px 20px">x</p><i style="width:40px;height:40px"></i></div></div>`;
  const out = responsiveInline(html);
  assert.match(out, /margin:0px 0px 0px 0px/, "negative side margin removed");
  assert.match(out, /margin:0px auto/, "frozen centring restored");
  assert.match(out, /margin:0px 20px/, "small symmetric margins kept");
  assert.match(out, /width:100%;max-width:896px;height:auto;aspect-ratio:896 \/ 504/, "wide photo shrinks with its shape");
  assert.match(out, /width:40px;height:auto;aspect-ratio:40 \/ 40/, "small icons keep their size and shape");
});

test("grid cards in custom code keep their desktop columns and stack on phones (browser)", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    const html = `<!doctype html><html><head><style>.card{display:grid;grid-template-columns:200px 400px;gap:20px;grid-template-areas:"media head" "media body"}.m{grid-area:media}.h{grid-area:head}.b{grid-area:body}</style></head><body><div data-visual-layout="desktop">
      <section class="section el-1" data-eid="1"><div class="section_row el-2" data-eid="2"><div class="row-column" style="width:100%">
        <div class="element-wrapper" data-eid="31"><div class="el-31 custom"><div class="custom-inner"><div class="card"><div class="h">head</div><div class="m">img</div><div class="b">text</div></div></div></div></div>
      </div></div></section></div></body></html>`;
    const { desktop } = await extractPageLayout(page, html);
    const custom = desktop.children[0].children[0].children[0].children[0];
    assert.equal(custom.kind, "custom");
    assert.match(custom.html!, /grid-template-columns:minmax\(0,200fr\) minmax\(0,400fr\)/, "desktop proportions kept");
    // Named areas keep the photo beside the text (safe-scissor advertorial).
    assert.match(custom.html!, /grid-template-areas:&quot;media head&quot; &quot;media body&quot;|grid-template-areas:"media head" "media body"/);
    assert.match(custom.html!, /class="m" style="[^"]*grid-row:media;grid-column:media/);
    assert.match(custom.html!, /@media \(max-width: 767px\)\{\.fl-stack\{grid-template-columns:minmax\(0,1fr\)!important;grid-template-areas:none!important\}\.fl-stack>\*\{grid-row:auto!important;grid-column:auto!important\}\}/, "phones stack the cards");
  } finally {
    await browser.close();
  }
});

test("a store-built competitor (no Funnelish markup) becomes native components, none dropped (browser)", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    const html = `<!doctype html><html><head><style>
      [data-visual-layout="mobile"]{display:none}@media(max-width:767px){[data-visual-layout="desktop"]{display:none}[data-visual-layout="mobile"]{display:block}}
      .js{display:contents}.step{display:flex;gap:12px}.num{background:#1d2a5c;color:#fff;border-radius:50%;width:28px;height:28px}.card{background:#eef3fb;border-radius:8px;padding:16px;max-width:500px}
    </style></head><body>${["desktop", "mobile"].map((v) => `<div data-visual-layout="${v}">
      <section class="section el-1" data-eid="1"><div class="section_row el-2" data-eid="2"><div class="row-column" style="width:100%">
        <div class="element-wrapper" data-eid="21"><div class="el-21"><div class="headline"><div class="headline-inner"><h2>Template</h2></div></div></div></div>
      </div></div></section>
      <div data-composition-scope="source-content-${v}"><div class="js"><main><section class="section shop-faq">
        <details><summary data-funnel-block="q1">Gebruik</summary><div><ul><li data-funnel-block="a1">Eén capsule per dag.</li></ul></div></details>
        <h2 data-funnel-block="h1">Hoe het werkt</h2>
        <div class="card"><div class="step"><span class="num" data-funnel-block="n1">1</span><div><h3 data-funnel-block="t1">Aanvullen</h3><p data-funnel-block="p1">NAC vult je glutathion aan.</p></div></div></div>
        <p data-funnel-block="p2">Tekst <strong>vet</strong> onder de stappen.</p>
      </section></main></div></div></div>`).join("")}</body></html>`;
    const layout = await extractPageLayout(page, html);
    const { config, report } = convertPage(target(), layout.desktop, { asset: assetMap });
    assert.deepEqual(report.warnings, []);
    assert.ok(report.created >= 6, "headline, paragraphs, faq and the step container are native");
    const all = JSON.stringify(config);
    for (const t of ["Gebruik", "Eén capsule per dag.", "Hoe het werkt", "Aanvullen", "NAC vult je glutathion aan.", "vet</strong> onder de stappen"])
      assert.ok(all.includes(t), "missing: " + t);
    const types = new Set<string>();
    walkConfig(config.editor.content, (n: any) => types.add(n.type));
    for (const t of ["faq", "headline", "paragraph", "container"]) assert.ok(types.has(t), "no native " + t);
    assert.ok(!types.has("custom"), "no custom-code fallback for plain store HTML");
  } finally {
    await browser.close();
  }
});

test("section 5 refuses a conversion that lost approved text, before saving", async () => {
  const { approvedTextCoverage } = await import("../backend/services/funnelQa.js");
  const html = `<div data-visual-layout="desktop"><p data-funnel-block="a">Eerste alinea van het artikel.</p><p data-funnel-block="b">Tweede alinea met <strong>vet</strong>.</p></div>`;
  const full = await approvedTextCoverage(html, { x: ["<p>Eerste alinea van het artikel.</p>", "<p>Tweede alinea met <strong>vet</strong>.</p>"] });
  assert.equal(full.ratio, 1);
  const lost = await approvedTextCoverage(html, { x: ["<p>Eerste alinea van het artikel.</p>"] });
  assert.equal(lost.ratio, 0.5);
  assert.deepEqual(lost.missing, ["Tweede alinea met vet."]);
});

test("competitor design survives section 5: one-side borders, title rules, uppercase and a 10px phone gutter (browser)", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    const html = `<!doctype html><html><head><style>
      [data-visual-layout="mobile"]{display:none}@media(max-width:767px){[data-visual-layout="desktop"]{display:none}[data-visual-layout="mobile"]{display:block}}
      .h2{text-transform:uppercase;margin:40px 0 0}.h2:after{content:"";display:block;height:3px;background:#1E4FA3;margin:14px 0 22px}
      .mech{border-left:3px solid #1E4FA3;background:#F7F9FC;padding:18px 20px}
      .stage{border-top:1px solid #E2E8F0;padding:22px 0 4px}main{max-width:600px;margin:0 auto}
      .check p{position:relative;padding:13px 0 13px 34px;border-bottom:1px solid #F0F4F9}.check p:before{content:"";position:absolute;left:2px;top:20px;width:14px;height:14px;border:2px solid #2E8B57}
      .stats{display:grid;grid-template-columns:1fr 1fr;gap:14px}.stat{background:#0F2A5C;color:#fff;padding:22px 18px}@media(max-width:767px){.stats{grid-template-columns:1fr}}
    </style></head><body>${["desktop", "mobile"].map((v) => `<div data-visual-layout="${v}">
      <div data-composition-scope="source-advertorial-${v}"><main>
        <h2 class="h2" data-funnel-block="h">Wat het onderzoek laat zien</h2>
        <div class="mech"><p data-funnel-block="m1">Hoestdrank onderdrukt de klachten.</p><p data-funnel-block="m2">Zodra je stopt, komt het terug.</p></div>
        <div class="check"><p data-funnel-block="c1"><strong>Volledige klinische dosis.</strong> 600 mg per capsule.</p></div>
        <div class="stats"><div class="stat"><span data-funnel-block="n1">91%</span><span data-funnel-block="l1">gaf aan makkelijker te ademen</span></div><div class="stat"><span data-funnel-block="n2">86%</span><span data-funnel-block="l2">minder luchtweginfecties</span></div></div>
        <div class="stage"><p data-funnel-block="s1">Elke ochtend een zware hoestbui.</p><p data-funnel-block="s2">Je partner is er inmiddels aan gewend.</p></div>
      </main></div></div>`).join("")}</body></html>`;
    const layout = await extractPageLayout(page, html);
    const { config } = convertPage(target(), layout.desktop, { asset: assetMap });
    const nodes: any[] = [];
    walkConfig(config.editor.content, (n: any) => nodes.push(n));
    const d = (n: any) => n.parent_states.default.states.default.style.desktop;
    const title = nodes.find((n) => n.type === "headline" && /onderzoek/.test(n.content));
    assert.equal(d(title).font.fontStyling.textTransform, "uppercase");
    assert.deepEqual(d(title).border.sides, { top: false, left: false, right: false, bottom: true });
    assert.equal(d(title).border.width, 3);
    assert.equal(d(title).padding.bottom, 14);
    const sides = nodes.filter((n) => n.type === "container").map((n) => d(n).border);
    assert.ok(sides.some((b) => b.width === 3 && b.color.toLowerCase() === "#1e4fa3" && b.sides?.left && !b.sides.top && !b.sides.right && !b.sides.bottom), "left accent bar only");
    assert.ok(sides.some((b) => b.width === 1 && b.sides?.top && !b.sides.left && !b.sides.bottom), "top separator only");
    // The checkbox drawn by ::before stays in front of the criterion, same size and colour.
    const crit = nodes.find((n) => n.type === "paragraph" && /klinische dosis/.test(n.content));
    assert.match(crit.content, /^(<p>)?<span style="display:inline-block;[^"]*width:14px;height:14px;border:2px solid #2e8b57;/i);
    assert.deepEqual(d(crit).border.sides, { top: false, left: false, right: false, bottom: true });
    // The stat grid: side by side with its 14px gap on desktop, stacked with the gap on phones.
    const grid = nodes.find((n) => n.type === "container" && n.children?.length === 2 && JSON.stringify(n).includes("86%"));
    assert.ok(grid, "stats container");
    assert.equal(d(grid).orientation, "row");
    assert.equal(grid.parent_states.default.states.default.style.mobile.orientation, "column");
    assert.deepEqual(grid.parent_states.default.states.default.style.mobile.children.map((c: any) => c.width), [100, 100]);
    const second = grid.children[1].children[0].parent_states.default.states.default.style;
    assert.equal(second.desktop.margin.left, 14);
    assert.equal(second.mobile.margin.top, 14);
    assert.equal(second.mobile.margin.left, 0);
    // Every block placed in a column keeps 10px from the phone's edges.
    const placed = nodes.filter((n) => n.type === "row").flatMap((r) => r.children.flatMap((c: any) => c.children));
    assert.ok(placed.length && placed.every((n: any) => { const m = n.parent_states.default.states.default.style.mobile?.margin; return m && m.left >= 10 && m.right >= 10; }), "phone gutter " + JSON.stringify(placed.map((n: any) => [n.type, n.parent_states.default.states.default.style.mobile?.margin, n.parent_states.default.states.default.style.desktop?.margin, n.parent_states.default.states.default.style.desktop?.padding])));
  } finally {
    await browser.close();
  }
});

test('native editorial grids and scrolling rows retain measured viewport geometry', async () => {
  const cards=(style:any,widths:number[],mobileWidths:number[])=>L('container',{
    scope:'source',widths,mobileWidths,style,
    children:widths.map((_,i)=>L('box',{scope:'source',children:[L('paragraph',{scope:'source',text:`Card ${i}`,html:`<p>Card ${i}</p>`})]})),
  });
  const grid=cards({desktop:{display:'grid',gridColumns:4,direction:'row'},mobile:{display:'grid',gridColumns:2,direction:'row'}},[25,25,25,25],[50,50,50,50]);
  const carousel=cards({desktop:{display:'flex',direction:'row',overflowX:'auto'},mobile:{display:'flex',direction:'row',overflowX:'auto'}},[30,30,30,30],[84,84,84,84]);
  const wrapped=cards({desktop:{display:'flex',direction:'row',flexWrap:'wrap'},mobile:{display:'flex',direction:'row',flexWrap:'wrap'}},[25,25,25,25],[50,50,50,50]);
  const {config}=convertPage(target(),L('root',{children:[grid,carousel,wrapped]}),{asset:assetMap});
  let css='';walkConfig(config.editor.content,n=>{if(n.type==='custom')css+=st(n).style.desktop.html||'';});
  assert.match(css,/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(css,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css,/flex:0 0 84%!important/);
  assert.match(css,/flex:0 0 50%!important/);
  assert.match(css,/flex-wrap:wrap!important/);
  assert.match(css,/overflow-x:auto!important/);
  assert.match(css,/@media\(max-width:767px\)/);
  const containers:any[]=[];
  walkConfig(config.editor.content,n=>{if(n.type==='container'&&n.children?.length===4)containers.push(n);});
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.setContent(`<style>${css}</style>`+containers.map(n=>`<div class="container el-${n.id}" style="display:flex;flex-wrap:wrap;width:360px">`+
      n.children.map(()=>'<div class="container-box" style="flex:1 1 0%;width:25%;max-width:25%;height:50px">Card</div>').join('')+'</div>').join(''));
    const boxes=await page.locator('.container').evaluateAll(elements=>elements.map(e=>({width:e.clientWidth,scrollWidth:e.scrollWidth,children:[...e.children].map(c=>({width:c.getBoundingClientRect().width,top:c.getBoundingClientRect().top}))})));
    assert.equal(boxes[0].children[0].width,180);
    assert.ok(boxes[0].children[2].top>boxes[0].children[0].top);
    assert.ok(Math.abs(boxes[1].children[0].width-302.4)<1);
    assert.ok(boxes[1].scrollWidth>boxes[1].width);
    assert.equal(boxes[2].children[0].width,180);
    assert.ok(boxes[2].children[2].top>boxes[2].children[0].top);
    assert.equal((await verifyNativeSlotGeometry(page,config)).ok,true);
    await page.locator(`.el-${containers[2].id}>.container-box`).first().evaluate(e=>(e as HTMLElement).style.setProperty('max-width','25%','important'));
    assert.equal((await verifyNativeSlotGeometry(page,config)).ok,false);
  } finally {await browser.close();}
});

test("Funnelish texts are native in both editor nestings: wrapper › el-N › paragraph and wrapper › paragraph.el-N (browser)", async () => {
  // Ear Cleaner (2026-12-23): the competitor's Funnelish version puts .paragraph/.headline
  // straight under the element wrapper; 32 texts became custom-code blocks in the editor.
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage();
    const html = `<html><body><main data-composition-scope="source">
      <div class="element-wrapper" data-eid="1"><div class="el-1"><div class="paragraph"><div class="paragraph-inner"><p>Template nesting text</p></div></div></div></div>
      <div class="element-wrapper" data-eid="2"><div class="paragraph el-2"><div class="paragraph-inner"><p>Flat nesting paragraph</p></div></div></div>
      <div class="element-wrapper" data-eid="3"><div class="headline el-3"><div class="headline-inner"><h2>Flat nesting headline</h2></div></div></div>
    </main></body></html>`;
    const { desktop } = await extractPageLayout(page, html);
    const kinds: Record<string, string> = {};
    const walk = (n: LayoutNode) => { if (n.text) kinds[n.text] = n.kind; n.children.forEach(walk); };
    walk(desktop);
    assert.equal(kinds["Template nesting text"], "paragraph");
    assert.equal(kinds["Flat nesting paragraph"], "paragraph");
    assert.equal(kinds["Flat nesting headline"], "headline");
    assert.ok(!Object.values(kinds).includes("unknown"));
  } finally { await browser.close(); }
});

test("section 5 text check ignores the Funnelish package list and order summary (browser)", async () => {
  // Ear Cleaner (2026-12-23): the live checkout showed the parameter packs while the approved
  // page kept the template's sample offers; the check failed a correct checkout at 94.2%.
  const { VISIBLE_TEXT } = await import("../backend/services/funnelishSave.js");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<body><h2>Kies je aanbieding</h2><div class="product-list"><p>3 x Sample 72% KORTING</p></div><div class="order-summary"><p>Priority Shipping</p></div><p>90 dagen garantie</p></body>`);
    const text = (await page.evaluate(VISIBLE_TEXT)) as string;
    assert.match(text, /Kies je aanbieding.*90 dagen garantie/);
    assert.doesNotMatch(text, /72%|Priority Shipping/);
  } finally { await browser.close(); }
});

test("the Shopify variant keeps its bundles row and its CTAs lead to it, not to the Stripe checkout", async () => {
  const { configQaNotes } = await import("../backend/services/funnelQa.js");
  const click = (n: any, c: any) => { st(n).interaction = { onClick: [c] }; return n; };
  const build = (sameSection: boolean) => {
    const t = target();
    const cart = click(node("button", 31, {}, { content: "IN WINKELWAGEN" }), { url: "www.YOUR_STORE.com/cart/VARIANT_ID:1", target: "", action: "goto-url" });
    const offers = node("row", 30, { children: [{ width: 100, children: [cart] }] }, { cols: "one" });
    const first = (t.editor.content as any).children[0];
    if (sameSection) first.children.push(offers);
    else (t.editor.content as any).children.push(node("section", 29, { children: [offers] }, { width: "full" }));
    return t;
  };
  const layout: LayoutNode = { kind: "root", style: { desktop: {} }, children: [
    { kind: "section", eid: "1", style: { desktop: {} }, children: [{ kind: "row", eid: "2", style: { desktop: {} }, children: [
      { kind: "column", style: { desktop: {} }, children: [{ kind: "button", eid: "13", text: "Bestel nu", style: { desktop: {} }, children: [] }] },
    ] }] },
  ] } as any;
  const actions = (c: NativeConfig) => { const out: any[] = []; walkConfig(c.editor.content, (n) => { for (const a of st0(n)) out.push([n.id, a.action, a.element || a.url]); }); return out; };
  const st0 = (n: any) => n.parent_states?.default?.states?.default?.interaction?.onClick ?? [];
  for (const same of [true, false]) {
    const { config, report } = convertPage(build(same), layout, { asset: () => null, page: "content" });
    const found = actions(config);
    assert.deepEqual(found.find(([id]) => id === 13), [13, "goto-element", "#30"]);
    assert.deepEqual(found.filter(([id]) => id === 31), [[31, "goto-url", "www.YOUR_STORE.com/cart/VARIANT_ID:1"]]);
    assert.ok(!found.some(([, action]) => action === "next-step"));
    assert.ok(!report.removed.includes(30) && !report.removed.includes(31));
    assert.equal(configQaNotes(config).filter((n) => /VARIANT_ID/.test(n)).length, 1);
  }
  // The Stripe variant has no cart buttons: its CTAs still go to the next step.
  const stripe = convertPage(target(), layout, { asset: () => null, page: "content" }).config;
  assert.deepEqual(actions(stripe).find(([id]) => id === 13)?.[1], "next-step");
});
