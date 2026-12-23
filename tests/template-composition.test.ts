import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { loadTemplates, composePages, fixedTemplate, renderComposedPage, finalPages } from "../backend/services/templateComposition.js";
import { sanitizeCapture } from "../backend/services/funnelCapture.js";
import { workspaceRoot } from "../backend/config.js";

const product={productName:"TestProduct",storeName:"TestStore",colour:"#305f85",master:"brand/master.webp",logo:"brand/logo.svg",price:"€29,95",compareAtPrice:"€60,00"};
const capture=sanitizeCapture({url:"https://competitor.test",title:"Foreign",language:"en",backgrounds:[],css:"body{background:magenta} .foreign{padding:900px}",html:'<body><nav><p>Foreign menu</p></nav><h1>Original <strong>title</strong></h1><p>First paragraph.</p><p>Second paragraph.</p><h2>Benefit</h2><img src="https://competitor.test/product.webp"><p>Benefit <strong>details</strong>.</p><ol><li>First step.</li><li>Second step.</li></ol><footer>Foreign footer</footer></body>'});

test('the same caption translates as both a source text node and a whole template paragraph', () => {
 const mixed={...capture,html:'<html><body><p data-funnel-block="caption">Original</p><div data-funnel-text="caption" data-funnel-text-caption="1"><i></i>Original</div></body></html>',blocks:[{id:'caption',source:'Original',kind:'html' as const,section:'hero',textNode:1}],media:[],visualVariants:{desktop:'',mobile:''}};
 const d=parseHTML(renderComposedPage(mixed,{caption:'Vertaald'},'nl-NL',{})).document;
 assert.equal(d.querySelector('p')!.textContent,'Vertaald');
 assert.equal(d.querySelector('div')!.textContent,'Vertaald');
});

test("six template pages preserve editorial data, our hero, formatting and intra-product destination",async()=>{
  const templates=await loadTemplates(workspaceRoot);
  const pages=composePages([{competitor:1,page:"advertorial",directory:"",capture},{competitor:1,page:"content",directory:"",capture}], [1],templates,product,"a".repeat(24));
  assert.deepEqual(pages.map(p=>p.page),[...finalPages]);
  const article=pages[0],sales=pages[1];
  assert.doesNotMatch(article.capture.html,/Foreign menu|Foreign footer|padding:900px|background:magenta|Comment1/);
  assert.match(article.capture.html, /data-component="article"/);assert.match(article.capture.html,/<strong>title<\/strong>/);
  const doc=parseHTML(article.capture.html).document;
  assert.equal(doc.querySelectorAll("[data-component=article] p").length,3);
  assert.equal(doc.querySelectorAll("[data-component=article] ol li").length,2);
  assert.match(doc.querySelector(".el-249532 a")!.getAttribute("href")!,/preview\/1\/content$/);
  assert.ok(doc.querySelector(".el-778015"),"our navbar retained");
  assert.match(sales.capture.html,/data-component="product-hero"/);
  assert.match(sales.capture.html,/image-text-left/);assert.doesNotMatch(sales.capture.html,/Lorem ipsum|TESTIMONIAL|100% veilig|13.591|MAAR 5 STUKS/);
  const rendered=renderComposedPage(article.capture,Object.fromEntries(article.capture.blocks.map(b=>[b.id,b.source])),"nl-NL",{});
  assert.match(rendered,/lang="nl-NL"/);assert.doesNotMatch(rendered,/<script/);
  assert.doesNotThrow(()=>renderComposedPage(sales.capture,Object.fromEntries(sales.capture.blocks.map(b=>[b.id,b.source])),"nl-NL",{}));
});

test("fixed pages differ only in the authorized placeholder replacements",async()=>{
  const templates=await loadTemplates(workspaceRoot);
  for(const page of ["checkout","upsell-thank-you","upsell-purchase","thank-you"] as const){
    const source=templates.html[page],actual=fixedTemplate(source,page,product);
    const expected=source.replace(/product[ _]?name/gi,product.productName).replace(/store[ _]?name/gi,product.storeName);
    // Product Name in checkout script comments is outside the footer and stays intact.
    if(page==="checkout"){
      const start=source.indexOf('section el-263588');
      assert.equal(actual.slice(0,start),source.slice(0,start));
      assert.equal(actual.replaceAll(product.storeName,"STORENAME"),source);
    }else assert.equal(actual,expected);
  }
});

test("missing data identifies the page and component; alternate competitor has its own six destinations",async()=>{
  const templates=await loadTemplates(workspaceRoot);
  const pages=composePages([], [2],templates,{...product,price:undefined,storeName:"",master:""},"b".repeat(24));
  assert.equal(pages.length,6);
  assert.ok(pages[0].capture.limitations.some(n=>n.includes("corpo editorial")));
  assert.ok(pages[1].capture.limitations.some(n=>n.includes("hero")&&n.includes("preço")));
  assert.ok(pages.every(p=>p.capture.limitations.some(n=>n.includes("Store Name"))));
  assert.match(pages[0].capture.html,/preview\/2\/content/);
});

test('a translated promise does not repeat the brand already in its template heading',()=>{
 const source={...capture,html:'<html><body><h1><strong>Archive™</strong> | <span data-funnel-block="promise"><strong>Original</strong></span></h1><p data-funnel-block="body">Original body</p></body></html>',blocks:[{id:'promise',source:'<strong>Original</strong>',kind:'html' as const,section:'hero'},{id:'body',source:'Original body',kind:'html' as const,section:'body'}],media:[],approvedFacts:{productName:'Archive'}};
 const html=renderComposedPage(source,{promise:'<strong>Archive — Keep documents together</strong>',body:'Archive — Keep this complete sentence in the body'},'nl-NL',{});
 const d=parseHTML(html).document;
 assert.equal(d.querySelector('h1')!.textContent,'Archive™ | Keep documents together');
 assert.equal(d.querySelector('p')!.textContent,'Archive — Keep this complete sentence in the body');
});
