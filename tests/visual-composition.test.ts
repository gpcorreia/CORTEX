import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { parseHTML } from "linkedom";
import { applyVisualAdaptation, type VisualAdaptationPlan } from "../backend/services/visualAdaptationPlan.js";
import {extractFontFaces} from '../backend/services/fontIsolation.js';
import {
  composeVisualPages,
  materializeVisualArchive,
  responsiveCapturedWidths,
  fillHero,
  templateTranslationBlocks,
  pruneMappedSource,
  hideUnprovenSidebarRecommendation,
} from "../backend/services/visualComposition.js";

test('removing the competitor sidebar releases its grid column for the retained article',()=>{
 const d=parseHTML('<html><body><div data-visual-node="grid"><article data-visual-node="article" data-funnel-block="article">Article copy stays</article><aside data-visual-node="aside" data-funnel-block="sidebar">Competitor sidebar</aside></div></body></html>').document;
 const snapshot:any={nodes:[{id:'grid',style:{display:'grid'},rect:{x:0,y:0,width:1100,height:500}},{id:'article',style:{display:'block'},rect:{x:0,y:0,width:700,height:500}},{id:'aside',style:{display:'block'},rect:{x:800,y:0,width:300,height:500}}],occurrences:[]};
 const map:any={keys:['t:article#1','t:sidebar#1'],sections:[{role:'story',items:[1]},{role:'sidebar',items:[2]}]};
 pruneMappedSource(d.body,map,snapshot);
 assert.equal(d.querySelector('aside'),null);assert.match(d.body.textContent!,/Article copy stays/);
 assert.equal((d.querySelector('[data-visual-node="grid"]') as HTMLElement).style.gridTemplateColumns,'minmax(0, 1fr)');
});

test('the template expert recommendation stays hidden without source evidence',()=>{
 const d=parseHTML('<html><body><aside><div class="element-wrapper"><p>Aanbevolen door experts in Nederland en België</p><p>★★★★★</p></div><p data-funnel-block="real">A real source benefit</p></aside></body></html>').document;
 hideUnprovenSidebarRecommendation(d.querySelector('aside')!);
 assert.ok(d.querySelector('[data-hidden-template-sample]'));
 assert.equal(d.querySelector('[data-funnel-block="real"]')!.closest('[data-hidden-template-sample]'),null);
});

test('a hero testimonial extracted as a direct text node keeps a translatable marker', () => {
 const hero=parseHTML('<html><body><section><p>Long Testimonial</p></section></body></html>').document.querySelector('section')!;
 const review={id:'review',source:'I flera år letade jag efter handdukar som på hotell. Nu har jag hittat dem och de håller sig mjuka efter varje tvätt.',kind:'html' as const,section:'hero',textNode:0};
 fillHero(hero,{productName:'Towella',storeName:'Towella',colour:'#333',master:'',logo:''},empty(),{}, {usps:[],review});
 const field=hero.querySelector('[data-funnel-text~="review"]')!;
 assert.ok(field);assert.equal(field.getAttribute('data-funnel-text-review'),'0');
 const capture={...empty('<html><body>'+hero.outerHTML+'</body></html>'),blocks:[review],visualVariants:{}};
 assert.match(renderComposedPage(capture,{review:'Jeg lette i flere år etter håndklær som på hotell. Nå har jeg funnet dem.'},'nb-NO',{}),/Jeg lette/);
});

test('non-Dutch template UI enters translation without wrapping layout nodes or changing source fields', () => {
 const d=parseHTML('<html><body><button>BESTEL <strong>NU</strong> MET KORTING</button><p data-funnel-block="source">Already bound</p><main data-composition-scope="source"><p>Original copy</p></main><p data-hidden-template-sample>Sample</p></body></html>').document;
 const blocks:any[]=[];templateTranslationBlocks(d.body,'nb-NO',blocks);
 assert.deepEqual(blocks.map(b=>b.source),['BESTEL','NU','MET KORTING']);
 assert.equal(d.querySelector('button')!.children.length,1);
 assert.equal(d.querySelector('[data-funnel-block="source"]')!.textContent,'Already bound');
 const ui:Record<string,string>={'BESTEL':'BESTILL','NU':'NÅ','MET KORTING':'MED RABATT'};
 const html=renderComposedPage({...empty(d.documentElement.outerHTML),blocks,visualVariants:{}},Object.fromEntries(blocks.map(b=>[b.id,ui[b.source]])),'nb-NO',{});
 assert.match(html,/BESTILL/);assert.doesNotMatch(html,/BESTEL/);
});

test('formatted monetary values stay outside UI translation and do not duplicate at non-breaking spaces',()=>{
 const d=parseHTML('<html><body><p><strong>1&#160;278,00&#160;kr</strong></p><button>BESTEL NU</button></body></html>').document;
 const blocks:any[]=[];templateTranslationBlocks(d.body,'nb-NO',blocks);
 assert.deepEqual(blocks.map(b=>b.source),['BESTEL NU']);
 const html=renderComposedPage({...empty(d.documentElement.outerHTML),blocks,visualVariants:{}},Object.fromEntries(blocks.map(b=>[b.id,'BESTILL NÅ'])),'nb-NO',{});
 assert.equal(parseHTML(html).document.querySelector('strong')!.textContent,'1\u00a0278,00\u00a0kr');
});

test('the localized promise does not repeat the product name already before the hero separator',()=>{
 const html='<html><body><h1><strong data-funnel-text="brand" data-funnel-text-brand="0">Towella</strong>™ | <span data-funnel-block="promise">Source</span></h1></body></html>';
 const result=renderComposedPage({...empty(html),blocks:[{id:'brand',source:'Towella',kind:'html',section:'template-ui',textNode:0},{id:'promise',source:'Source',kind:'html',section:'hero'}],visualVariants:{},approvedFacts:{productName:'Towella'}},{brand:'Towella',promise:'Towella håndklesett i 8 deler'},'nb-NO',{});
 assert.match(parseHTML(result).document.querySelector('h1')!.textContent!,/^Towella™ \| håndklesett i 8 deler$/);
});

test('the generated animated hero wins over an edited competitor still; a manual choice remains authoritative', () => {
 const source={...empty(),media:[{id:'visualHero',url:'https://competitor.test/hero.webp',kind:'image' as const}]};
 const p={...product,heroImage:'',generatedHeroImage:'brand/hero.gif',assetOverrides:{'//competitor.test/hero.webp':'brand/competitor-edited.webp'}};
 const create=()=>parseHTML('<html><body><section><div class="is-image-wrapper"><img src="template.webp"></div></section></body></html>').document.querySelector('section')!;
 const generated=create();fillHero(generated,p,source);
 assert.equal(generated.querySelector('img')!.getAttribute('src'),'project:brand/hero.gif');
 const manual=create();fillHero(manual,{...p,heroImage:'brand/manual.webp'},source);
 assert.equal(manual.querySelector('img')!.getAttribute('src'),'project:brand/manual.webp');
 const fallback=create();fillHero(fallback,{...p,generatedHeroImage:''},source);
 assert.equal(fallback.querySelector('img')!.getAttribute('src'),'project:brand/competitor-edited.webp');
});

test('captured full-viewport sections resize without stretching ordinary fixed-width content', () => {
  const d=parseHTML('<html><body><section data-visual-node="wide" style="width:1440px;max-width:1440px;margin-left:-135px"></section><img data-visual-node="photo" style="width:300px"></body></html>').document;
  const snapshot:any={width:1440,nodes:[{id:'wide',rect:{x:0,width:1440}},{id:'photo',rect:{x:0,width:300}}]};
  responsiveCapturedWidths(d.body,snapshot);
  assert.equal((d.querySelector('section') as HTMLElement).style.width,'100vw');
  assert.equal((d.querySelector('section') as HTMLElement).style.marginLeft,'calc(50% - 50vw)');
  assert.equal((d.querySelector('img') as HTMLElement).style.width,'300px');
});
import {
  renderComposedPage,
  type TemplateSet,
} from "../backend/services/templateComposition.js";
import { validateCompositionPlan } from "../backend/services/compositionPlan.js";
import {
  savePageCapture,
  readPageCaptures,
  type PageCapture,
} from "../backend/services/funnelCapture.js";
import {
  inspectVisual,
  compareImages,
} from "../backend/services/originalCapture.js";

const empty = (html = ""): PageCapture => ({
  url: "https://fixture.invalid/",
  title: "Fixture",
  language: "en",
  html,
  css: "",
  blocks: [],
  media: [],
  limitations: [],
});
const product = {
  productName: "OtherBrand",
  storeName: "OtherStore",
  colour: "#123456",
  master: "",
  logo: "",
  heroHeading: "OtherBrand | Original promise",
  heroUsps: ["One", "Two", "Three", "Four", "Five"],
};

test('font extraction retains responsive/support conditions and ignores braces in strings',()=>{
  const result=extractFontFaces('@media(max-width:767px){@scope(.card){@supports(display:grid){@font-face{font-family:Demo;src:url(demo.woff2)}}.card::before{content:"}"}}}');
  assert.equal(result.faces.length,1);
  assert.deepEqual(result.faces[0].conditions,['@media(max-width:767px)','@supports(display:grid)']);
  assert.match(result.css,/content:"}"/);
  assert.doesNotMatch(result.css,/@font-face/);
});

test("visual adaptation binds ordered source paragraphs and rejects stale or foreign plans", async () => {
  const archive = await mkdtemp(path.join(os.tmpdir(), "visual-plan-"));
  try {
    await mkdir(path.join(archive, "desktop"));
    const bytes = JSON.stringify({ nodes: [] });
    await writeFile(path.join(archive, "desktop/snapshot.json"), bytes);
    const plan: VisualAdaptationPlan = {version:1, locale:"nl-NL", productName:product.productName,
      captures:{"advertorial/desktop":createHash("sha256").update(bytes).digest("hex")}, references:{},
      pages:{advertorial:{operations:[{kind:"replace",nodes:{desktop:["v1"]},reason:"Retain editorial order",evidence:"fixture source",component:"story",sourceFields:{body:["a","b"]}}]}}};
    const catalogue = {story:{markup:{desktop:'<section><div data-component-field="body"></div></section>'}}};
    const source = [{id:"a",source:"<strong>First</strong>",kind:"html" as const,section:"body"},{id:"b",source:"Second < literal",kind:"html" as const,section:"body",textNode:0}];
    const document = () => parseHTML('<html><body><main><div data-visual-node="prefix-v1">Old</div></main></body></html>').document;
    const d = document();
    await applyVisualAdaptation(d,d.querySelector('main')!,archive,'advertorial','desktop',plan,catalogue,source,product.productName);
    const paragraphs = [...d.querySelectorAll('p')];
    assert.equal(paragraphs.length,2);
    assert.equal(paragraphs[0].getAttribute('data-funnel-block'),'a');
    assert.equal(paragraphs[1].textContent,'Second < literal');
    assert.equal(paragraphs[1].getAttribute('data-funnel-text-b'),'0');
    for (const [badPlan,name,message] of [[{...plan,captures:{}},product.productName,/desatualizado/],[plan,'ForeignBrand',/outro produto/]] as const) {
      const doc = document();
      await assert.rejects(applyVisualAdaptation(doc,doc.querySelector('main')!,archive,'advertorial','desktop',badPlan,catalogue,source,name),message);
    }
  } finally { await rm(archive,{recursive:true,force:true}); }
});

test('approved product facts update text without altering markup or unrelated numbers',()=>{
 const capture={...empty('<html><body><p>OldBrand™ — 1+1 GRATIS</p><p>60 dagen geld-terug-garantie</p><p>Ik ben 60 jaar.</p><style>.x{width:60px}</style></body></html>'),visualVariants:{desktop:'',mobile:''},approvedFacts:{sourceBrand:'OldBrand',productName:'OtherBrand',bundleText:'2+1 GRATIS',guaranteeDays:90}};
 const d=parseHTML(renderComposedPage(capture,{},'nl-NL',{})).document;assert.equal(d.querySelector('p')!.textContent,'OtherBrand™ — 2+1 GRATIS');assert.equal(d.querySelectorAll('p')[1].textContent,'90 dagen geld-terug-garantie');assert.equal(d.querySelectorAll('p')[2].textContent,'Ik ben 60 jaar.');assert.equal(d.querySelector('style')!.textContent,'.x{width:60px}');
});

test("section boundaries retain prefixes and insert missing IDs in captured order", () => {
  const capture = {
    ...empty(
      '<p data-funnel-block="b1">A</p><img data-funnel-media="m1"><p data-funnel-block="b2">B</p><p data-funnel-block="b3">C</p>',
    ),
    blocks: ["b1", "b2", "b3"].map((id) => ({
      id,
      source: id,
      kind: "html" as const,
      section: "body",
    })),
    media: [{ id: "m1", kind: "image" as const, url: "a" }],
  };
  for (const planned of [
    { sectionStarts: ["b2"] },
    { sections: [["b1"], ["b3"]] },
  ]) {
    const plan = validateCompositionPlan(
      {
        version: 1,
        pages: { advertorial: planned, content: { sections: [] } },
      },
      [{ page: "advertorial", capture }],
    );
    assert.deepEqual(plan.pages.advertorial.sections.flat(), [
      "b1",
      "m1",
      "b2",
      "b3",
    ]);
  }
});

test("direct text nodes translate in both responsive DOMs without new layout wrappers", () => {
  const capture = {
    ...empty(
      '<html><body><div data-funnel-text="b1" data-funnel-text-b1="0">Question <i>?</i></div><div data-funnel-text="b1" data-funnel-text-b1="1"><i>?</i>Question </div><img data-funnel-media="m1"><img data-funnel-media="m1"><div data-funnel-background="m2"></div></body></html>',
    ),
    visualVariants: { desktop: "", mobile: "" },
    blocks: [
      {
        id: "b1",
        source: "Question ",
        kind: "html" as const,
        section: "body",
        textNode: 0,
      },
    ],
    media: [
      { id: "m1", url: "project:image.webp", kind: "image" as const },
      { id: "m2", url: "project:background.webp", kind: "background" as const },
    ],
  };
  const d = parseHTML(
    renderComposedPage(capture, { b1: "Vraag " }, "nl-NL", {
      m1: "/image.webp",
      m2: "/background.webp",
    }),
  ).document;
  const elements = [...d.querySelectorAll("[data-funnel-text]")];
  assert.equal(elements[0].firstChild?.textContent, "Vraag ");
  assert.equal(elements[1].lastChild?.textContent, "Vraag ");
  assert.equal(d.querySelectorAll("span").length, 0);
  assert.ok(
    [...d.querySelectorAll("img")].every(
      (e) => e.getAttribute("src") === "/image.webp",
    ),
  );
  assert.match(
    d.querySelector("[data-funnel-background]")!.getAttribute("style")!,
    /background\.webp/,
  );
});

test("archive references remain portable when projects move", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "portable-capture-"));
  try {
    const project = path.join(root, "project");
    await savePageCapture(project, 1, "content", {
      ...empty(),
      visualArchive: path.join(project, "funil/original-captures/a"),
    });
    const saved = JSON.parse(
      await readFile(
        path.join(project, "funil/copy/competitor-1/content/page.json"),
        "utf8",
      ),
    );
    assert.equal(saved.visualArchive, "funil/original-captures/a");
    assert.equal(
      (await readPageCaptures(project))[0].capture.visualArchive,
      path.join(project, "funil/original-captures/a"),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("full archive composition preserves template pixels, nested CSS, responsive source text and native FAQ", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "visual-composition-")),
    project = path.join(root, "project");
  const template = path.join(root, "template"),
    source = path.join(root, "source");
  const cssHash = createHash("sha256").update("nested").digest("hex"),
    outerHash = createHash("sha256").update("outer").digest("hex");
  const regularFont=(await readFile('node_modules/@fontsource/poppins/files/poppins-latin-400-normal.woff2')).toString('base64');
  const boldFont=(await readFile('node_modules/@fontsource/poppins/files/poppins-latin-700-normal.woff2')).toString('base64');
  const templateHtml = `<!doctype html><html><head><style>@font-face{font-family:FixtureFace;font-weight:400;src:url(data:font/woff2;base64,${regularFont})}@media(max-width:767px){@font-face{font-family:FixtureFace;font-weight:400;src:url(data:font/woff2;base64,${boldFont})}}footer{font-family:FixtureFace}html,body{margin:0;padding:0;font:18px Arial;color:#123}nav{height:48px;background:#aee}.hero{padding:10px;display:flex;gap:12px}.article{width:75%}.sidebar{width:25%}footer{height:70px;background:#ddd}.desktop{display:block}.mobile{display:none}@media(max-width:767px){.desktop{display:none}.mobile{display:block}}</style></head><body><main><nav class="nav">Template nav</nav><section><div class="row-column"><div class="hero"><p>Function/Promise</p><p>USP1</p></div></div></section><section><div class="article">Sample</div><aside class="sidebar">Sidebar</aside></section><footer class="footer">Template footer</footer><input type="radio" name="plan" checked></main></body></html>`;
  const sourceHtml = `<!doctype html><html><head><link rel="stylesheet" href="../resources/${outerHash}.css"><style>@font-face{font-family:FixtureFace;font-weight:400;src:url(data:font/woff2;base64,${boldFont})}.source-grid{font-family:FixtureFace}html,body{margin:0;padding:0}.source-grid{display:grid;grid-template-columns:1fr 1fr}.faq-content-wrapper{display:grid;grid-template-rows:0fr}.faq-content{overflow:hidden}.faq:not(.active) .faq-content{visibility:hidden}.faq-header{display:flex;justify-content:space-between}.faq.active>.faq-header{border-bottom:1px solid silver}@media(max-width:767px){.source-grid{grid-template-columns:1fr}}</style></head><body><main><section><div>Breadcrumb</div><h1 data-visual-node="v1">Editorial headline longer than twenty</h1></section><section><div class="source-grid"><p>Original <strong>emphasis</strong>.</p><div class="badge">Direct badge</div></div><div class="faq"><div class="faq-header"><div class="faq-title">A question?</div></div><div class="faq-content-wrapper"><div class="faq-content"><p>Full answer.</p></div></div></div></section></main></body></html>`;
  for (const [archive, html] of [
    [template, templateHtml],
    [source, sourceHtml],
  ]) {
    await mkdir(path.join(archive, "resources"), { recursive: true });
    for (const view of ["desktop", "mobile"]) {
      await mkdir(path.join(archive, view), { recursive: true });
      await writeFile(
        path.join(archive, view, "preview.html"),
        html.replace(
          "Direct badge",
          view === "mobile" ? "Mobile-only badge" : "Direct badge",
        ),
      );
      await writeFile(
        path.join(archive, view, "snapshot.json"),
        JSON.stringify({
          height: 900,
          width: view === "mobile" ? 390 : 1200,
          overflow: 0,
          html,
          nodes:
            archive === source
              ? [
                  {
                    id: "v1",
                    parent: null,
                    tag: "H1",
                    text: "Editorial headline longer than twenty",
                    rect: { x: 0, y: 0, width: 400, height: 40 },
                    style: { "font-size": "32px" },
                    before: {},
                    after: {},
                    lines: 1,
                  },
                ]
              : [],
          occurrences: [],
          sheets: [],
          fonts: [],
        }),
      );
    }
  }
  await writeFile(
    path.join(source, "resources", outerHash + ".css"),
    `@import "${cssHash}.css"; .badge{color:rgb(120,0,0)}`,
  );
  await writeFile(
    path.join(source, "resources", cssHash + ".css"),
    ".source-grid{gap:17px}",
  );
  const pages = [
    "advertorial",
    "content",
    "checkout",
    "upsell-thank-you",
    "upsell-purchase",
    "thank-you",
  ] as const;
  const templates: TemplateSet = {
    html: Object.fromEntries(
      pages.map((p) => [p, templateHtml]),
    ) as TemplateSet["html"],
    fingerprint: "fixture",
    visual: Object.fromEntries(
      pages.map((p) => [
        p,
        {
          archive: template,
          components: {
            articleSlot: ".article",
            sidebar: ".sidebar",
            hero: ".hero",
            navbar: [".nav"],
            footer: ".footer",
          },
        },
      ]),
    ),
  };
  const captures = ["advertorial", "content"].map((page) => ({
    competitor: 1,
    page: page as "advertorial" | "content",
    directory: "",
    capture: { ...empty(), visualArchive: source },
  }));
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const server = createServer(async (req, res) => {
    try {
      if (req.url?.startsWith("/api/")) {
        const relative = registry[req.url.split("/").pop()!];
        res.setHeader(
          "content-type",
          relative.endsWith(".css") ? "text/css" : "image/svg+xml",
        );
        res.end(await readFile(path.join(project, relative)));
      } else {
        res.setHeader("content-type", "text/html");
        res.end(htmlByPath[req.url || "/"]);
      }
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  const registry: Record<string, string> = {},
    htmlByPath: Record<string, string> = {};
  try {
    const original = await materializeVisualArchive(
      template,
      "desktop",
      project,
      "id",
    );
    Object.assign(registry, original.assets);
    htmlByPath["/original"] = original.html;
    const untouched = await composeVisualPages(
      captures,
      [1],
      templates,
      product,
      "id",
      project,
      { stage: "template" },
    );
    htmlByPath["/template"] = untouched[0].capture.html;
    const composed = await composeVisualPages(
      captures,
      [1],
      templates,
      product,
      "id",
      project,
    );
    const ad = composed[0];
    Object.assign(registry, ad.capture.localAssets);
    assert.ok(ad.capture.blocks.some((b) => b.source === "Direct badge"));
    assert.ok(ad.capture.blocks.some((b) => b.source === "Mobile-only badge"));
    assert.ok(ad.capture.blocks.some((b) => b.source === "A question?"));
    assert.ok(!ad.capture.blocks.some((b) => b.source === "Breadcrumb"));
    assert.doesNotMatch(ad.capture.html, /@import/);
    const ids = [
      ...parseHTML(ad.capture.html).document.querySelectorAll(
        "[data-visual-node]",
      ),
    ].map((e) => e.getAttribute("data-visual-node"));
    assert.equal(ids.length, new Set(ids).size);
    htmlByPath["/composed"] = renderComposedPage(
      ad.capture,
      Object.fromEntries(ad.capture.blocks.map((b) => [b.id, b.source])),
      "en",
      {},
    );
    // Reused Funnelish class names must not let source !important rules enter
    // a Library component. Exercise both responsive DOMs in the real browser.
    for (const view of ["desktop", "mobile"]) {
      const file = path.join(source, view, "preview.html");
      await writeFile(file,(await readFile(file,"utf8")).replace('</head>','<style>.collision{color:red!important;padding:99px!important}</style></head>'));
    }
    templates.visual!.advertorial!.components!.adaptationCatalogue = {fixture:{markup:{
      desktop:'<section class="section_wrapper_42" data-library-component="fixture"><style>.section_wrapper_42{width:181px}.section_wrapper_42 .collision{color:rgb(0,128,0);padding:3px}</style><p class="collision">Library text</p></section>',
      mobile:'<section class="section_wrapper_42" data-library-component="fixture"><style>.section_wrapper_42{width:181px}.section_wrapper_42 .collision{color:rgb(0,128,0);padding:3px}</style><p class="collision">Library text</p></section>'}}};
    const adaptation:VisualAdaptationPlan={version:1,locale:'en',captures:{},references:{},pages:{advertorial:{operations:[{kind:'replace',nodes:{desktop:['v1'],mobile:['v1']},component:'fixture',reason:'Preserve Library style isolation',evidence:'fixture'}]}}};
    for(const page of ['advertorial','content'])for(const view of ['desktop','mobile'])adaptation.captures[page+'/'+view]=createHash('sha256').update(await readFile(path.join(source,view,'snapshot.json'))).digest('hex');
    const adapted=(await composeVisualPages(captures,[1],templates,product,'id',project,{adaptation}))[0];
    htmlByPath['/adapted']=renderComposedPage(adapted.capture,Object.fromEntries(adapted.capture.blocks.map(b=>[b.id,b.source])),'en',{});
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const address = server.address() as { port: number };
    browser = await chromium.launch({ channel: "chrome" });
    for (const viewport of [
      { width: 1200, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const context = await browser.newContext({ viewport }),
        p = await context.newPage();
      await p.goto(`http://127.0.0.1:${address.port}/original`);
      await p.screenshot({
        path: path.join(root, "original.png"),
        fullPage: true,
      });
      await p.goto(`http://127.0.0.1:${address.port}/template`);
      await p.screenshot({
        path: path.join(root, "local.png"),
        fullPage: true,
      });
      const diff = await compareImages(
        path.join(root, "original.png"),
        path.join(root, "local.png"),
        root,
      );
      assert.equal(
        diff.changedPixels,
        0,
        "template wrappers must not change its pixels",
      );
      await p.evaluate(()=>document.fonts.ready);
      const footerWidth=await p.locator('footer:visible').evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);return r.getBoundingClientRect().width;});
      await p.goto(`http://127.0.0.1:${address.port}/composed`);
      await p.evaluate(()=>document.fonts.ready);
      assert.equal(await p.locator('footer:visible').evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);return r.getBoundingClientRect().width;}),footerWidth,'source font with identical family name must not override template font bytes');
      const wrapper = p.locator(
        `[data-visual-layout="${viewport.width === 390 ? "mobile" : "desktop"}"] [data-composition-scope]`,
      );
      assert.equal(
        await wrapper
          .locator(".source-grid")
          .evaluate((e) => getComputedStyle(e).gap),
        "17px",
      );
      assert.equal(
        await wrapper.locator(".badge").textContent(),
        viewport.width === 390 ? "Mobile-only badge" : "Direct badge",
      );
      assert.equal(await wrapper.locator('h1').evaluate(e=>getComputedStyle(e).fontSize),'26px');
      assert.equal(await wrapper.locator('.source-grid p').evaluate(e=>getComputedStyle(e).fontSize),'18px');
      assert.equal(await wrapper.locator('.source-grid p').evaluate(e=>getComputedStyle(e).fontFamily),'Poppins');
      await wrapper.locator("summary").click();
      assert.equal(await wrapper.locator("details").getAttribute("open"), "");assert.equal(await wrapper.locator("summary").evaluate(e=>getComputedStyle(e).borderBottomWidth),"1px");
      assert.ok(await wrapper.locator(".faq-content p").isVisible());
      assert.ok((await wrapper.locator('.faq-content-wrapper').boundingBox())!.height>10,'native disclosure must expand the actual clipped answer, not only its hidden child box');
      const snapshot = await inspectVisual(p);
      assert.equal(snapshot.overflow, 0);
      await p.goto(`http://127.0.0.1:${address.port}/adapted`);
      const collision=p.locator(`[data-visual-layout="${viewport.width===390?'mobile':'desktop'}"] .collision`);
      assert.equal(await collision.evaluate(e=>getComputedStyle(e).color),'rgb(0, 128, 0)');
      assert.equal(await collision.evaluate(e=>getComputedStyle(e).padding),'3px');assert.equal(await collision.evaluate(e=>getComputedStyle(e.parentElement!).width),'181px');
      await context.close();
    }
  } finally {
    await browser?.close();
    await new Promise<void>((r) => server.close(() => r()));
    await rm(root, { recursive: true, force: true });
  }
});

test("a bare competitor promise drops its own trailing brand before our 'Product™ |' headline", async () => {
  const { promiseWithoutBrand } = await import("../backend/services/visualComposition.js");
  const block = (id: string, source: string) => ({ id, source, kind: "html" as const, section: "x" });
  const blocks = [block("b2", "Get SafePro X now"), block("b3", "Why SafePro X works"), block("b4", "SafePro X in the box")];
  assert.equal(
    promiseWithoutBrand("Escape your car in&#160;<em>6 seconds</em> with&#160;SafePro&#160;X.", blocks),
    "Escape your car in&#160;<em>6 seconds</em>",
  );
  assert.equal(
    promiseWithoutBrand("Sleep better with Melatonin.", blocks),
    "Sleep better with Melatonin.",
    "a word that is not the page's brand stays",
  );
});

test("the comparison-table component takes the competitor's rows in our design, theme colour and product photo", async () => {
  const { finishComparison } = await import("../backend/services/visualComposition.js");
  const markup = await readFile("funnelish-library/auditoria-templates-louvidian/Templates/sales-page/components/adaptation/comparison-table/desktop.html", "utf8");
  const { document } = parseHTML(`<html><body>${markup}</body></html>`);
  // As applyVisualAdaptation leaves it: three rows bound, the rest hidden.
  const field = (k: string) => document.querySelector(`[data-component-field="${k}"]`)!;
  field("f1").innerHTML = "8 features that count"; field("f1").setAttribute("data-funnel-block", "b32");
  field("f3").innerHTML = "Cheap hammer"; field("f3").setAttribute("data-funnel-block", "b85");
  ["Breaks glass", "Works underwater", "Child-safe"].forEach((t, i) => {
    field(`f${i + 4}`).innerHTML = t;
    field(`f${i + 4}`).setAttribute("data-funnel-block", `b${90 + i}`);
  });
  for (let i = 7; i <= 11; i++) field(`f${i}`).setAttribute("data-hidden-template-sample", "true");
  finishComparison(document, { productName: "Knipora", colour: "#173551", master: "brand/product-master-r1.webp" });
  const block = document.querySelector("[data-comparison-block]")!;
  assert.equal(block.querySelectorAll(".vc-product .vc-feature").length, 3);
  assert.deepEqual(
    [...block.querySelectorAll(".vc-other .vc-feature-text")].map((e) => [e.textContent, e.getAttribute("data-funnel-block")]),
    [["Breaks glass", "b90"], ["Works underwater", "b91"], ["Child-safe", "b92"]],
    "the alternative's column repeats the rows (crosses), translatable",
  );
  const css = [...block.querySelectorAll("style")].map((s) => s.textContent).join("");
  assert.match(css, /grid-template-rows: repeat\(3,/);
  assert.match(css, /--section-bg: #173551;/, "theme colour, not the template green");
  assert.doesNotMatch(css, /#2D553C|@import/);
  assert.equal(block.querySelector("img[data-comparison-product]")!.getAttribute("src"), "project:brand/product-master-r1.webp");
  assert.match(block.querySelector(".vc-product .vc-product-name")!.textContent!, /Product™/, "named by authorizedTemplateText afterwards");
});

test("a store product hero: promise under a bare product-name <h1>, pill USPs split at '&', no stock/countdown lines", async () => {
  const { sourceHeroFacts, fillUspLine } = await import("../backend/services/visualComposition.js");
  const { applyBlock } = await import("../backend/services/funnelPreview.js");
  const pill = (ids: string) => `<span data-funnel-text="${ids}" ${ids.split(" ").map((id, i) => `data-funnel-text-${id}="${i + 1}"`).join(" ")}><svg></svg>`;
  // linkedom splits "Clears Tar &amp; Mucus Buildup" into three text nodes (indices 1, 2, 3).
  const { document } = parseHTML(`<html><body class="gradient link-btns--arrow action-btns--center"><main><section>
    <img alt="NAC Detox"><img alt="NAC Detox"><img alt="NAC Detox">
    <h1 data-funnel-block="t">NAC Detox</h1>
    <p data-funnel-block="p">Clear decades of tar from your lungs in 60 days.</p>
    <div>${pill("a b c")}
 Clears Tar &amp; Mucus Buildup </span>${pill("u2")}Helps Cravings Fade</span>${pill("u3")}Reduces Inflammation</span>${pill("u4")}Restores Easy Breathing</span></div>
    <p data-funnel-block="s">LOW STOCK — limited quantities available</p>
    <p data-funnel-block="cd">Early Xmas Sale ends midnight</p>
    <button data-funnel-block="cta">Add to cart</button>
  </section></main></body></html>`);
  const html = (id: string, source: string, role?: string) => ({ id, source, kind: "html" as const, section: "s", ...(role ? { role } : {}) });
  const text = (id: string, source: string, textNode: number) => ({ ...html(id, source), textNode });
  const blocks = [
    html("t", "NAC Detox", "headline"), html("p", "Clear decades of tar from your lungs in 60 days."),
    text("a", "\n Clears Tar ", 1), text("b", "&amp;", 2), text("c", " Mucus Buildup ", 3),
    text("u2", "Helps Cravings Fade", 1), text("u3", "Reduces Inflammation", 1), text("u4", "Restores Easy Breathing", 1),
    html("s", "LOW STOCK — limited quantities available"), html("cd", "Early Xmas Sale ends midnight"), html("cta", "Add to cart"),
  ] as any[];
  const facts = sourceHeroFacts(document.querySelector("section")!, blocks);
  assert.equal(facts.promise?.id, "p", "the sentence under a product-name <h1> is the promise");
  assert.equal(facts.cta?.id, "cta", "a theme class on <body> does not make every line a button");
  assert.equal(facts.ctaExtra, undefined);
  assert.deepEqual(facts.uspGroups?.map((g) => g.map((b) => b.id)), [["a", "b", "c"], ["u2"], ["u3"], ["u4"]]);
  assert.ok(!facts.usps.some((b) => ["p", "s", "cd"].includes(b.id)), "promise, stock and countdown lines are not USPs");
  // The split pill survives serialisation: translation finds each fragment again.
  const out = parseHTML("<html><body><p>USP1</p></body></html>").document;
  fillUspLine(out.querySelector("p")!, facts.uspGroups![0]);
  const reparsed = parseHTML(out.toString()).document;
  applyBlock(reparsed, facts.uspGroups![0][0], "Verwijdert teer ");
  applyBlock(reparsed, facts.uspGroups![0][2], " slijmophoping");
  assert.equal(reparsed.querySelector("p")!.textContent, "Verwijdert teer & slijmophoping");
});

test("hero offer: the first bundle's price, struck price and stated discount (never computed when stated)", async () => {
  const { sourceOffer } = await import("../backend/services/visualComposition.js");
  const { parseHTML } = await import("linkedom");
  const { document: d } = parseHTML(`<html><body><section><select><option>Default - €38,95</option></select>
    <div class="bar"><span>Buy 1</span><span>50% OFF</span><div><div class="bar-price">€33,99</div><div class="bar-full-price">€76,95</div></div></div>
    <div class="bar"><span>Buy 2</span><span>75% OFF</span><div><div class="bar-price">€33,99</div><div class="bar-full-price">€153,90</div></div></div></section></body></html>`);
  const facts: any = { usps: [] };
  assert.deepEqual(sourceOffer(d.querySelector("section")!, facts), { price: "€33,99", compareAt: "€76,95" });
  assert.equal(facts.discountPercent, 50);
});

test("reviewer names: the short name line of a review card, never a separator", async () => {
  const { reviewerName } = await import("../backend/services/visualComposition.js");
  assert.equal(reviewerName("Linda M., 65 · ✓ Verified"), "Linda M., 65");
  assert.equal(reviewerName("·"), "");
  assert.equal(reviewerName("I'd been clearing my throat every morning for years."), "");
});

test("split FAQ operations become one list with every question in order", async () => {
  const { mergeFaqOperations } = await import("../backend/services/visualAdaptationPlan.js");
  const op = (nodes: string[], fields: Record<string, string[]>) => ({ kind: "replace", component: "faq", nodes: { desktop: nodes }, sourceFields: fields, reason: "", evidence: "e" }) as any;
  const [merged, ...rest] = mergeFaqOperations([
    op(["v1", "v2"], { f1: ["h"], f2: ["q1"], f3: ["a1"], f4: ["q2"], f5: ["a2"] }),
    op(["v3"], { f1: [], f2: ["q3"], f3: ["a3"], f4: [], f5: [] }),
  ], "desktop");
  assert.equal(rest.length, 0);
  assert.deepEqual(merged.nodes.desktop, ["v1", "v2", "v3"]);
  assert.deepEqual(merged.sourceFields, { f1: ["h"], f2: ["q1"], f3: ["a1"], f4: ["q2"], f5: ["a2"], f6: ["q3"], f7: ["a3"] });
});

test("editorial typography leaves the competitor's figures and accent colours alone", async () => {
  const { isFigure, isNeutralDark } = await import("../backend/services/visualComposition.js");
  for (const t of ["01", "91%", "4,8/5", " 07 "]) assert.ok(isFigure(t), t);
  for (const t of ["Hoe het werkt", "2024 voerde een team", ""]) assert.ok(!isFigure(t), t);
  for (const c of ["rgb(48, 48, 48)", "rgb(26, 26, 26)", "#4A5568", undefined]) assert.ok(isNeutralDark(c), String(c));
  for (const c of ["rgb(255, 255, 255)", "rgb(30, 79, 163)", "#0F2A5C", "rgb(184, 203, 232)"]) assert.ok(!isNeutralDark(c), c);
});

test("checkout, upsell and thank-you pages get our logo and the funnel colour on the main button", async () => {
  const { brandFixedPage } = await import("../backend/services/visualComposition.js");
  const { parseHTML } = await import("linkedom");
  const { document } = parseHTML(`<html><body>
    <div class="element-wrapper" data-eid="405501"><div class="img"><img src="/logo-circle.png" data-src="//img.funnelish.com/x/underpin-3.png"></div></div>
    <div class="element-wrapper" data-eid="249533"><div class="btn-container"><a class="btn" style="background:#d76809">Ja</a></div></div>
    <div class="element-wrapper" data-eid="936019"><div class="btn-container"><a class="btn" style="background:#b0b3ba">Nee, bedankt</a></div></div>
  </body></html>`);
  brandFixedPage(document as any, { logos: ['[data-eid="405501"] img'], brandAccents: ['[data-eid="249533"] .btn'] }, { logo: "brand/logo.svg", colour: "#a14d2a" });
  const img = document.querySelector("img")!;
  assert.equal(img.getAttribute("src"), "project:brand/logo.svg");
  assert.equal(img.getAttribute("data-src"), null, "the template placeholder never comes back");
  const [yes, no] = [...document.querySelectorAll(".btn")] as any[];
  assert.match(yes.getAttribute("style"), /#a14d2a/);
  assert.match(no.getAttribute("style"), /#b0b3ba/, "the secondary button stays neutral");
});

test("the template's reviews block takes the competitor's first reviews, the market flags and no duplicates", async () => {
  const { fillTopReviews } = await import("../backend/services/visualComposition.js");
  const { parseHTML } = await import("linkedom");
  const card = (eid: string, name: string) => `<div class="element-wrapper" data-eid="${eid}">
    <div><img src="//img.funnelish.com/x/MAIN%20IMAGE.png"></div><div><img src="//img.funnelish.com/x/flag-nl.png"></div>
    <h2>${name}</h2><div><img src="//img.funnelish.com/x/trustpilot.webp"></div><p>"TEXT"</p></div>`;
  const { document: d } = parseHTML(`<html><body><div class="row-column">
    <div class="element-wrapper container_224139">
      <div data-eid="819570"><h2>Beoordeeld met een <strong>4,8/5</strong> door meer <strong>dan 12.220 tevreden klanten</strong></h2></div>
      ${card("248924", "Peter van Dijk")}${card("463837", "Daan de Jong")}${card("819013", "Emma Bakker")}
    </div></div></body></html>`);
  // Two competitor reviews in the testimonials component (AI plan): name f5/f7, text f6/f8, photo i0/i4, flag i1/i5.
  const { document: body } = parseHTML(`<html><body><main><div data-library-component="testimonials" id="t">
    <h3 data-component-field="f2" data-funnel-block="b72">Echte gebruikers.</h3>
    <div class="cbox"><img data-component-image="i0" data-funnel-media="vp9" src="data:image/gif;base64,R0"><img data-component-image="i1" src="x" data-hidden-template-sample="true">
      <p data-component-field="f5" data-funnel-block="b74">Ilona M.</p><p data-component-field="f6" data-funnel-block="b77">"Ik sliep weer door."</p></div>
    <div class="cbox"><img data-component-image="i4" src="data:image/gif;base64,R0"><img data-component-image="i5" src="x">
      <p data-component-field="f7" data-funnel-block="b78">Erzsébet H.</p><p data-component-field="f8" data-funnel-block="b81">"Eindelijk vrij."</p></div>
  </div></main></body></html>`);
  const source: any = { blocks: [{ id: "b90", kind: "html", source: "<p>Beoordeeld met 4.9/5 door 3.400 klanten</p>" }] };
  const result: any = fillTopReviews(d as any, body.querySelector("main")!, { block: ".container_224139", summary: '[data-eid="819570"] h2', cards: ['[data-eid="248924"]', '[data-eid="463837"]', '[data-eid="819013"]'] }, {}, source, ["funil/market-flags/nl.png", "funil/market-flags/be.png"]);
  assert.equal(result.cards, 2);
  const [first, second, third] = ["248924", "463837", "819013"].map((id) => d.querySelector(`[data-eid="${id}"]`)!);
  assert.equal(first.querySelector("h2")!.textContent, "Ilona M.");
  assert.equal(first.querySelector("h2")!.getAttribute("data-funnel-block"), "b74", "bound to the competitor text for the translation");
  assert.equal(first.querySelector("p")!.getAttribute("data-funnel-block"), "b77");
  const [photo, flag] = [...first.querySelectorAll("img")];
  assert.equal(photo.getAttribute("data-funnel-media"), "vp9", "the competitor photo (a page media)");
  assert.equal(flag.getAttribute("src"), "project:funil/market-flags/nl.png");
  assert.equal([...second.querySelectorAll("img")][1].getAttribute("src"), "project:funil/market-flags/be.png");
  assert.ok(second.querySelector("img")!.closest("[data-hidden-template-sample]"), "no photo: the frame is hidden, not the sample");
  assert.equal(third.getAttribute("data-hidden-template-sample"), "true", "no third review: no sample TEXT card");
  assert.equal(body.querySelector("#t"), null, "the reviews moved up: the emptied component goes, nothing shows twice");
  assert.match(d.querySelector('[data-eid="819570"] h2')!.textContent!, /4\.9\/5.*3\.400 tevreden klanten/);
  // No competitor reviews at all: the block is hidden.
  const { document: d2 } = parseHTML(`<html><body><div class="container_224139"><h2>x</h2></div></body></html>`);
  fillTopReviews(d2 as any, parseHTML("<html><body><main></main></body></html>").document.querySelector("main")!, { block: ".container_224139", cards: [] }, {}, { blocks: [] } as any);
  assert.equal(d2.querySelector(".container_224139")!.getAttribute("data-hidden-template-sample"), "true");
});

test("a press image keeps the competitor's displayed width (strip of logos, Ear Cleaner 2026-12-24)", async () => {
  const { pressImageStyle } = await import("../backend/services/visualComposition.js");
  const { parseHTML } = await import("linkedom");
  const img = parseHTML('<img data-visual-node="v280">').document.querySelector("img")!;
  const snapshot = { nodes: [{ id: "v280", rect: { x: 0, y: 0, width: 1170, height: 153 } }] } as any;
  assert.match(pressImageStyle(snapshot, img), /^width:1170px!important;max-width:100%!important/);
  assert.match(pressImageStyle({ nodes: [] } as any, img), /^width:140px!important/, "unknown geometry keeps the single-logo size");
});
