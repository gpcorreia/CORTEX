import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseHTML } from "linkedom";
import { adaptLibraryComponents, adaptMappedReviews, adaptMappedCommerce, applyMappedOfferPrices, withoutConsumed } from "../backend/services/libraryAdaptation.js";
import {readItems,type PageMap} from '../backend/services/pageMap.js';

const dir = "funnelish-library/auditoria-templates-louvidian/Templates/sales-page/components/adaptation";
async function catalogue() {
  const out: Record<string, any> = {};
  for (const name of ["comparison-table", "reviews"]) {
    const html = await readFile(path.join(dir, name, "desktop.html"), "utf8");
    out[name] = { markup: { desktop: html, mobile: html }, cards: name === "reviews" ? 9 : undefined };
  }
  return out;
}
const page = (body: string) => parseHTML(`<html><body><main>${body}</main></body></html>`).document;
const row = (n: number, feature: string, other = "❌") =>
  `<tr><td data-funnel-block="f${n}">${feature}</td><td><span data-funnel-block="y">✅</span></td><td><span data-funnel-block="n${n}">${other}</span></td></tr>`;

test('semantic reviews use Library cards, preserve photo/text pairs and keep following FAQ',async()=>{
 const d=page('<div><div><h2 data-funnel-block="title" data-visual-node="v1">Reviews</h2><img src="https://source/a.webp" data-visual-node="v2"><p data-funnel-block="name" data-visual-node="v3">Alice</p><p data-funnel-block="body" data-visual-node="v4">A real customer comment, with all of its original detail.</p></div><p data-funnel-block="faq" data-visual-node="v5">The FAQ after the reviews must stay.</p></div>');
 const root=d.querySelector('main')!,snapshot:any={width:1200,nodes:[1,2,3,4,5].map(n=>({id:'v'+n,rect:{x:0,y:n*100,width:300,height:100},style:{display:'block','font-size':'18'}})),occurrences:[{node:'v2',kind:'image',url:'https://source/a.webp'}]};
 const items=readItems(root,snapshot).map(x=>x.item),n=(key:string)=>items.findIndex(i=>i.key.startsWith(key))+1;
 const map={digest:'x',keys:items.map(i=>i.key),texts:items.map(i=>i.text),kinds:items.map(i=>i.kind),sections:[{role:'reviews',name:'Reviews',items:[n('t:title'),n('i:'),n('t:name'),n('t:body')],title:n('t:title'),subtitle:0,reviews:[{name:n('t:name'),nameText:'Alice',texts:[n('t:body')],photo:n('i:')}]}]} as PageMap;
 adaptMappedReviews(root,map,snapshot,await catalogue(),'desktop',['nl.png']);
 const card=root.querySelector('[data-review-source="0"]')!;
 assert.ok(card,'new component survives removal of source nodes');
 assert.match(card.textContent!,/Alice/);assert.match(card.textContent!,/all of its original detail/);
 assert.equal(card.querySelector('[data-component-image="i0"]')?.getAttribute('src'),'https://source/a.webp');
 assert.ok(root.querySelector('[data-funnel-block="faq"]'));
});

test('semantic reviews preserve both subtitle and rating summary once across card groups', async () => {
 const d=page('<section><h2 data-funnel-block="title">Reviews</h2><p data-funnel-block="subtitle">Real customers</p><p data-funnel-block="summary">Rated 4.7/5 by more than 15,000 satisfied customers.</p><p data-funnel-block="name">Alice</p><p data-funnel-block="body">A real customer comment with the complete original text.</p></section>');
 const root=d.querySelector('main')!,elements=[...root.querySelectorAll('*')];
 elements.forEach((e,i)=>e.setAttribute('data-visual-node',String(i)));
 const snapshot:any={nodes:elements.map((_,i)=>({id:String(i),rect:{x:0,y:i*100,width:300,height:50},style:{}})),occurrences:[]};
 const items=readItems(root,snapshot).map(x=>x.item),n=(key:string)=>items.findIndex(i=>i.key.startsWith(key))+1;
 const review={name:n('t:name'),nameText:'Alice',texts:[n('t:body')],photo:0};
 const map={keys:items.map(i=>i.key),sections:[{role:'reviews',name:'Reviews',items:items.map((_,i)=>i+1),title:n('t:title'),subtitle:n('t:subtitle'),texts:[n('t:summary')],reviews:[review,review]}]} as PageMap;
 const components=await catalogue();components.reviews.cards=1;
 adaptMappedReviews(root,map,snapshot,components,'desktop');
 assert.equal(root.querySelectorAll('[data-funnel-block="summary"]').length,1);
 const summary=root.querySelector('[data-component-field="f2"]')!;
 assert.match(summary.textContent!,/Real customers/);
 assert.match(summary.textContent!,/Rated 4.7\/5/);
 assert.equal(root.querySelectorAll('[data-review-source]').length,2);
});

test("a competitor comparison table and its mobile cards become our comparison table", async () => {
  const d = page(`<section data-visual-node="a-v1"><div data-visual-node="a-v2"><h3 data-funnel-block="t">3 features that count</h3><p data-funnel-block="s">Hammer vs. Pro</p></div>
    <div data-visual-node="a-v3"><table><thead><tr><th>Feature</th><th data-funnel-block="p">Pro</th><th data-funnel-block="o">Cheap hammer</th></tr></thead>
    <tbody>${row(1, "Breaks glass", "⚠️ Needs a swing")}${row(2, "Works underwater")}${row(3, "Cuts belts")}</tbody></table></div>
    <div class="mobile-cards" data-visual-node="a-v4"><div class="r"><div data-funnel-block="f1">Breaks glass</div><div>✅</div><div>❌</div></div></div>
    <div data-funnel-block="after">Final score</div></section>`);
  const trace = adaptLibraryComponents(d.querySelector("main")!, await catalogue(), "desktop");
  assert.equal(trace[0].component, "comparison-table");
  assert.deepEqual(trace[0].nodes, ["v2", "v3", "v4"]);
  assert.match(trace[0].notes.join(), /parcial/);
  assert.equal(d.querySelector("table"), null);
  const ours = d.querySelector("[data-library-adapted=comparison-table]")!;
  assert.equal(ours.querySelector('[data-component-field="f1"]')!.getAttribute("data-funnel-block"), "t");
  assert.equal(ours.querySelector('[data-component-field="f3"]')!.textContent, "Cheap hammer");
  assert.equal(ours.querySelector('[data-component-field="f5"]')!.getAttribute("data-funnel-block"), "f2");
  assert.equal(ours.querySelector('[data-component-field="f7"]')!.textContent, ""); // emptied, removed by finishComparison
  assert.ok(d.querySelector('[data-funnel-block="after"]'), "content after the table stays");
});

test("customer comments become our comment cards; guarantee cards do not", async () => {
  const card = (n: number, name: string, extra = "") =>
    `<div class="rv-card"><img src="/api/x/${n}.webp"><div class="rv-name" data-funnel-block="n${n}">${name}</div><span class="rv-verified" data-funnel-block="v">Verified</span><div class="rv-stars" data-funnel-block="st">★★★★★</div><div class="rv-topic" data-funnel-block="h${n}">Topic ${n}</div><div class="rv-text" data-funnel-block="x${n}">I tested it on an old car window and it worked the very first time.${extra}</div></div>`;
  const d = page(`<section><h2 data-funnel-block="title" data-visual-node="a-v1">Thousands trust it</h2>
    <div class="rating" data-visual-node="a-v2"><div data-funnel-block="score">4.9</div><div data-funnel-block="count">Based on 3,728 reviews</div></div>
    <div class="rv-grid" data-visual-node="a-v3">${card(1, "Oliver R.")}${card(2, "Nina F.")}${card(3, "Mark H.")}${card(4, "Laura W.")}</div></section>
    <section><h2 data-funnel-block="g">Our guarantee</h2><div class="guarantee-cards"><div class="g-card"><h3 data-funnel-block="g1">60 days</h3><p data-funnel-block="g2">Not happy? Send it back within sixty days for a full refund.</p></div><div class="g-card"><h3 data-funnel-block="g3">Free returns</h3><p data-funnel-block="g4">We pay the return shipping, no questions asked at all.</p></div></div></section>`);
  const trace = adaptLibraryComponents(d.querySelector("main")!, await catalogue(), "desktop", ["funil/market-flags/nl.png", "funil/market-flags/be.png"]);
  assert.equal(trace.length, 1);
  assert.deepEqual(trace[0].nodes, ["v1", "v2", "v3"]);
  const ours = d.querySelector("[data-library-adapted=reviews]")!;
  assert.equal(ours.querySelector('[data-component-field="f1"]')!.getAttribute("data-funnel-block"), "title");
  assert.match(ours.querySelector('[data-component-field="f2"]')!.textContent!, /4\.9 Based on 3,728 reviews/);
  assert.equal(ours.querySelector('[data-component-field="f3"]')!.textContent, "Oliver R.");
  assert.equal(ours.querySelector('[data-component-field="f4"] strong')!.getAttribute("data-funnel-block"), "h1");
  assert.equal(ours.querySelector('img[data-component-image="i0"]')!.getAttribute("src"), "/api/x/1.webp");
  assert.equal(ours.querySelector('img[data-component-image="i1"]')!.getAttribute("src"), "project:funil/market-flags/nl.png");
  assert.equal(ours.querySelector('img[data-component-image="i3"]')!.getAttribute("src"), "project:funil/market-flags/be.png");
  assert.ok(!ours.textContent!.includes("Verified"));
  // The four cards share one sliding row (carousel); sample cards 5–9 are gone.
  const rows = [...ours.querySelectorAll(".el-615211")];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].querySelectorAll(":scope > .container-box").length, 4);
  assert.ok(rows[0].hasAttribute("data-review-carousel"));
  assert.match(ours.querySelector("style")!.textContent!, /scroll-snap-type:x mandatory/);
  // The guarantee section is untouched.
  assert.ok(d.querySelector(".guarantee-cards"));
  // The AI plan no longer touches these nodes.
  const ops = [{ nodes: { desktop: ["v3"] } }, { nodes: { desktop: [] as string[] } }];
  assert.equal(withoutConsumed(ops, d.querySelector("main")!, "desktop").length, 1);
});

test("a review grid with fewer than five stars is left as the competitor's", async () => {
  const d = page(`<div class="rv-grid">${[1, 2].map((n) => `<div class="rv-card"><div class="rv-name" data-funnel-block="n${n}">Name ${n}</div><div class="rv-stars" data-funnel-block="s">★★★★</div><div data-funnel-block="x${n}">It was fine but the clip broke after two weeks of daily use.</div></div>`).join("")}</div>`);
  assert.equal(adaptLibraryComponents(d.querySelector("main")!, await catalogue(), "desktop").length, 0);
});

test('semantic review groups with eight cards reuse the readable carousel layout',async()=>{
 const d=page('<section><h2 data-funnel-block="title">Reviews</h2><p data-funnel-block="name">Alice</p><p data-funnel-block="body">A complete customer experience with the product.</p></section>');
 const root=d.querySelector('main')!,elements=[...root.querySelectorAll('*')];
 elements.forEach((e,i)=>e.setAttribute('data-visual-node',String(i)));
 const snapshot:any={nodes:elements.map((_,i)=>({id:String(i),rect:{x:0,y:i*100,width:300,height:50},style:{}})),occurrences:[]};
 const items=readItems(root,snapshot).map(x=>x.item),n=(key:string)=>items.findIndex(i=>i.key.startsWith(key))+1;
 const review={name:n('t:name'),nameText:'Alice',texts:[n('t:body')],photo:0};
 const map={digest:'test',texts:items.map(i=>i.text),kinds:items.map(i=>i.kind),title:n('t:title'),headings:[],hero:{title:0,price:0,cta:0,caption:0,usps:[],review:[],reviewer:'',rating:'',reviewCount:'',image:0,gallery:[]},customerCount:'',keys:items.map(i=>i.key),sections:[{role:'reviews',name:'Reviews',items:items.map((_,i)=>i+1),title:n('t:title'),subtitle:0,texts:[],image:0,caption:0,faq:[],reviews:Array.from({length:8},()=>review)}]} as PageMap;
 adaptMappedReviews(root,map,snapshot,await catalogue(),'desktop');
 const track=root.querySelector('[data-review-carousel]')!;
 assert.ok(track);
 assert.equal(track.querySelectorAll('[data-review-source]').length,8);
 assert.match(root.querySelector('style')!.textContent!,/flex:0 0 calc/);
});

test('mapped reviews retain a source rating/count image once without duplicating customer photos', async () => {
 const f=commerceFixture('<section><h2 data-funnel-block="title">Customer reviews</h2><img src="https://source/summary.png" alt="4.8 · 12,523 reviews"><div><img src="https://source/summary.png" alt="4.8 · 12,523 reviews"></div><article><img src="https://source/photo.webp"><b data-funnel-block="name">Alice</b><p data-funnel-block="body">A real review with its complete original content.</p></article></section>');
 f.map.sections=[{role:'reviews',name:'Reviews',items:f.map.keys.map((_,i)=>i+1),title:f.number('t:title'),subtitle:0,texts:[],image:f.number('i://source/summary.png'),caption:0,faq:[],reviews:[{name:f.number('t:name'),nameText:'Alice',texts:[f.number('t:body')],photo:f.number('i://source/photo.webp')}]}];
 adaptMappedReviews(f.root,f.map,f.snapshot,await catalogue(),'desktop');
 const component=f.root.querySelector('[data-library-adapted="reviews"]')!;
 const summary=component.querySelectorAll('[data-review-summary-image]');
 assert.equal(summary.length,1,JSON.stringify([...summary].map(e=>e.outerHTML)));
 assert.equal(summary[0].getAttribute('src'),'https://source/summary.png');
 assert.match(summary[0].getAttribute('alt')||'',/12,523/);
 assert.equal(summary[0].closest('[data-hidden-template-sample]'),null);
 assert.equal(component.querySelectorAll('img[src="https://source/photo.webp"]').length,1);
 assert.equal(component.querySelectorAll('[data-review-source]').length,1);
 f.map.sections[0].rating='4.8';f.map.sections[0].reviewCount='12,523+';
 const second=commerceFixture('<section><h2 data-funnel-block="title">Customer reviews</h2><img src="https://source/summary.png" alt="4.8 · 12,523 reviews"><div><img src="https://source/summary.png" alt="4.8 · 12,523 reviews"></div><article><img src="https://source/photo.webp"><b data-funnel-block="name">Alice</b><p data-funnel-block="body">A real review with its complete original content.</p></article></section>');
 second.map.sections=f.map.sections;
 adaptMappedReviews(second.root,second.map,second.snapshot,await catalogue(),'mobile');
 const native=second.root.querySelector('[data-review-summary-proof]')!;
 assert.equal(native.textContent,'4.8/5 · 12,523+');
 assert.match(native.getAttribute('style')||'',/font-size:18px/);
 assert.equal(native.closest('[data-hidden-template-sample]'),null);
 assert.equal(second.root.querySelectorAll('[data-review-summary-image]').length,0);
 assert.equal(second.root.querySelectorAll('img[src="https://source/photo.webp"]').length,1);
});

function commerceFixture(body:string) {
 const d=page(body),root=d.querySelector('main')!;
 const elements=[...root.querySelectorAll('*')];elements.forEach((e,i)=>e.setAttribute('data-visual-node','n'+i));
 const snapshot:any={nodes:elements.map((e,i)=>({id:'n'+i,rect:{x:0,y:i*50,width:e.tagName==='IMG'&&!e.getAttribute('src')?.includes('photo')?60:300,height:50},style:{display:'block'}})),occurrences:elements.filter(e=>e.tagName==='IMG').map(e=>({node:e.getAttribute('data-visual-node'),kind:'image',url:e.getAttribute('src')}))};
 const items=readItems(root,snapshot).map(x=>x.item);
 const map={digest:'fixture',keys:items.map(i=>i.key),texts:items.map(i=>i.text),kinds:items.map(i=>i.kind),sections:[]} as unknown as PageMap;
 return {d,root,snapshot,map,number:(key:string)=>items.findIndex(i=>i.key.startsWith(key))+1};
}

test('a mapped comparison arranged in rows uses the Library component and retains its labels',async()=>{
 const f=commerceFixture('<section><h2 data-funnel-block="title">Product versus alternatives</h2><p data-funnel-block="subtitle">Compare them</p><img src="/product.webp"><p data-funnel-block="other">Ordinary towel</p>'+['Heavyweight cotton','Long fibres','Soft after washing','No lint','Dries quickly'].map((s,i)=>`<div><p data-funnel-block="row${i}">${s}</p><img src="/yes.svg"><img src="/no.svg"></div>`).join('')+'</section>');
 f.map.sections=[{role:'comparison',name:'Comparison',items:f.map.keys.map((_,i)=>i+1),title:f.number('t:title'),subtitle:f.number('t:subtitle'),texts:[],reviews:[],faq:[],image:0,caption:0}];
 adaptMappedCommerce(f.root,f.map,f.snapshot,{productName:'Towella',logo:'',colour:'#333'},await catalogue(),'mobile');
 const c=f.root.querySelector('[data-library-adapted="comparison-table"]')!;assert.ok(c);
 assert.equal(c.querySelector('[data-component-field="f3"]')!.textContent,'Ordinary towel');
 assert.equal(c.querySelector('[data-component-field="f8"]')!.textContent,'Dries quickly');
 assert.equal(c.querySelector('[data-component-field="f4"]')!.getAttribute('data-funnel-block'),'row0');
});

test('mapped reviews retain the source verification status and date',async()=>{
 const f=commerceFixture('<section><h2 data-funnel-block="title">Reviews</h2><article><img src="/photo.webp"><p data-funnel-block="name">Alice</p><p data-funnel-block="proof">Verified buyer · 5 December 2026</p><p data-funnel-block="body">Soft towels after every wash.</p></article></section>');
 f.map.sections=[{role:'reviews',name:'Reviews',items:f.map.keys.map((_,i)=>i+1),title:f.number('t:title'),subtitle:0,texts:[],reviews:[{name:f.number('t:name'),nameText:'Alice',texts:[f.number('t:body')],photo:f.number('i:/photo')}],faq:[],image:0,caption:0}];
 adaptMappedReviews(f.root,f.map,f.snapshot,await catalogue(),'desktop');
 assert.equal(f.root.querySelector('[data-review-source-meta]')!.textContent,'Verified buyer · 5 December 2026');
 assert.equal(f.root.querySelector('[data-review-source-meta]')!.getAttribute('data-funnel-block'),'proof');
});

test('mapped column comparisons preserve every outcome and alternative in shared rows without competitor branding',()=>{
 const icons=(name:string)=>['yes','no','yes'].map(value=>`<div><img src="/${name}-${value}.png"></div>`).join('');
 const f=commerceFixture(`<section><h2 data-funnel-block="heading">Product comparison</h2><div><div></div><div></div><div><p data-funnel-block="brands">Other brands</p></div><div><p data-funnel-block="methods">Other methods</p></div></div><div><div>${['First benefit','Second benefit','Third benefit'].map((s,i)=>`<p data-funnel-block="feature${i}">${s}</p>`).join('')}</div><div><img src="/old-logo.png">${icons('product')}</div><div>${icons('brands')}</div><div>${icons('methods')}</div></div></section><p data-funnel-block="following">Following content stays</p>`);
 const items=f.map.keys.map((_,i)=>i+1).filter(n=>n!==f.number('t:following'));
 f.map.sections=[{role:'comparison',name:'Comparison',items,title:f.number('t:heading'),subtitle:0,texts:[],reviews:[],faq:[],image:0,caption:0}];
 adaptMappedCommerce(f.root,f.map,f.snapshot,{productName:'NewBrand',logo:'brand/logo.svg',colour:'#345678'});
 const table=f.root.querySelector('[data-mapped-comparison] table')!;
 assert.ok(table);assert.equal(table.querySelectorAll('tbody tr').length,3);
 assert.equal(table.querySelectorAll('tbody td').length,12);
 assert.equal(table.querySelector('thead img')?.getAttribute('src'),'project:brand/logo.svg');
 assert.ok(!table.innerHTML.includes('/old-logo.png'));
 assert.match(table.textContent!,/Other brands/);assert.match(table.textContent!,/Other methods/);
 assert.deepEqual([...table.querySelectorAll('tbody tr:nth-child(2) img')].map(e=>e.getAttribute('src')),['/product-no.png','/brands-no.png','/methods-no.png']);
 assert.ok(f.root.querySelector('[data-funnel-block="following"]'));
});

test('mapped icon/text badge pairs use a responsive grid without consuming unrelated content',()=>{
 const f=commerceFixture(`<section>${['Delivery','Guarantee','Support','Customers'].map((v,i)=>`<div><img src="/badge-${i}.png"><p data-funnel-block="badge${i}">${v}</p></div>`).join('')}</section><p data-funnel-block="following">Following content stays</p>`);
 const items=f.map.keys.map((_,i)=>i+1).filter(n=>n!==f.number('t:following'));
 f.map.sections=[{role:'other',name:'Trust icons',items,title:0,subtitle:0,texts:items.filter(n=>f.map.kinds[n-1]==='text'),reviews:[],faq:[],image:0,caption:0}];
 adaptMappedCommerce(f.root,f.map,f.snapshot,{productName:'NewBrand',logo:'',colour:'#345678'});
 assert.equal(f.root.querySelectorAll('[data-mapped-badges]>div').length,4);
 assert.match(f.root.querySelector('[data-mapped-badges] style')!.textContent!,/repeat\(2,minmax\(0,1fr\)\)/);
 assert.ok(f.root.querySelector('[data-funnel-block="following"]'));
});

test('only the two mapped final-offer amounts change after translation, keeping copy and other prices',()=>{
 const map={keys:['t:old#1','t:now#1'],texts:['Valeur totale : 35.00€',"Seulement aujourd’hui : 24.95€"],sections:[{role:'offer',items:[1,2]}]} as PageMap;
 const source='<html><body><p data-funnel-block="old">Totale waarde: <s>€ 35,00</s></p><p data-funnel-block="now">Alleen vandaag: <strong>€ 24,95</strong></p><p>Unrelated price € 24,95</p></body></html>';
 const result=applyMappedOfferPrices(source,map,{price:'€29,95',compareAtPrice:'€60,00'});
 assert.match(result,/<s>€60,00<\/s>/);assert.match(result,/<strong>€29,95<\/strong>/);
 assert.match(result,/Unrelated price € 24,95/);assert.match(result,/Alleen vandaag:/);
 assert.equal(applyMappedOfferPrices(source,map,{}),source);
});

test('a reused rating image above a guarantee cannot move mapped reviews before their title',async()=>{
 const f=commerceFixture('<section><img src="https://source/rating.png"><p data-funnel-block="guarantee">Guarantee before reviews</p></section><section><h2 data-funnel-block="title">Customer reviews</h2><img src="https://source/photo.png"><p data-funnel-block="name">Alice</p><p data-funnel-block="body">A real customer comment with the complete original experience.</p></section>');
 const items=f.map.keys.map((_,i)=>i+1).filter(n=>n!==f.number('t:guarantee'));
 f.map.sections=[{role:'reviews',name:'Reviews',items,title:f.number('t:title'),subtitle:0,texts:[],reviews:[{name:f.number('t:name'),nameText:'Alice',texts:[f.number('t:body')],photo:f.number('i://source/photo.png')}],faq:[],image:0,caption:0}];
 adaptMappedReviews(f.root,f.map,f.snapshot,await catalogue(),'mobile');
 const guarantee=f.root.querySelector('[data-funnel-block="guarantee"]')!,component=f.root.querySelector('[data-library-adapted="reviews"]')!;
 assert.ok(component);assert.ok(f.root.innerHTML.indexOf('data-funnel-block="guarantee"')<f.root.innerHTML.indexOf('data-library-adapted="reviews"'), f.root.innerHTML.slice(0,200));
 assert.equal(component.querySelector('[data-component-image="i0"]')?.getAttribute('src'),'https://source/photo.png');
});

test('mapped comparison with several alternatives goes into OUR comparison-table: one alternatives card with crosses, product card with checks (Ear Cleaner 2026-12-23)',async()=>{
 const icons=(name:string)=>['yes','no','yes'].map(value=>`<div><img src="/${name}-${value}.png"></div>`).join('');
 const f=commerceFixture(`<section><p data-funnel-block="eyebrow">What makes it special?</p><h2 data-funnel-block="heading">NewBrand vs. other products</h2><div><div></div><div></div><div><p><span data-funnel-block="brands1">Other</span> <span data-funnel-block="brands2">brands</span></p></div><div><p data-funnel-block="methods">Other methods</p></div></div><div><div>${['First benefit','Second benefit','Third benefit'].map((s,i)=>`<p data-funnel-block="feature${i}">${s}</p>`).join('')}</div><div><img src="/old-logo.png">${icons('product')}</div><div>${icons('brands')}</div><div>${icons('methods')}</div></div></section><p data-funnel-block="following">Following content stays</p>`);
 const items=f.map.keys.map((_,i)=>i+1).filter(n=>n!==f.number('t:following'));
 const cat=await catalogue();cat['comparison-table'].inheritedStyle={desktop:{'text-align':'center',color:'rgb(17, 17, 17)'}};
 f.map.sections=[{role:'comparison',name:'Comparison',items,title:f.number('t:heading'),subtitle:f.number('t:eyebrow'),texts:[],reviews:[],faq:[],image:0,caption:0}];
 adaptMappedCommerce(f.root,f.map,f.snapshot,{productName:'NewBrand',logo:'brand/logo.svg',colour:'#345678'},cat,'desktop');
 assert.equal(f.root.querySelector('[data-mapped-comparison]'),null,'no generic table when the Library component fits');
 const c=f.root.querySelector('[data-library-adapted="comparison-table"]')!;
 assert.ok(c);
 assert.match(c.getAttribute('style')||'',/text-align:\s*left/,'own base alignment, not the competitor container centre');
 assert.match(c.getAttribute('style')||'',/color/,'other inherited styles stay');
 assert.equal(c.querySelector('[data-component-field="f1"]')!.textContent,'What makes it special?');
 assert.equal(c.querySelector('[data-component-field="f2"]')!.textContent,'NewBrand vs. other products');
 assert.equal(c.querySelector('[data-component-field="f3"]')!.textContent!.replace(/\s+/g,' '),'Other brands / Other methods');
 assert.deepEqual([4,5,6].map(i=>c.querySelector(`[data-component-field="f${i}"]`)!.textContent),['First benefit','Second benefit','Third benefit']);
 assert.equal(c.querySelector('[data-component-field="f4"]')!.getAttribute('data-funnel-block'),'feature0','rows keep their translation markers');
 assert.ok(!c.innerHTML.includes('/old-logo.png')&&!c.innerHTML.includes('-yes.png'),'competitor icons and logo are not carried over');
 assert.ok(f.root.querySelector('[data-funnel-block="following"]'));
});
