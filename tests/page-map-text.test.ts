import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { MappedView, type PageMap } from '../backend/services/pageMap.js';
import type { VisualSnapshot } from '../backend/services/originalCapture.js';
import { applyBlock } from '../backend/services/funnelPreview.js';

function view(html: string, ids: string[]) {
  const document = parseHTML('<html><body>' + html + '</body></html>').document;
  const map = { keys: ids.map(id => 't:' + id + '#1') } as PageMap;
  const elements=[...document.body.querySelectorAll('*')];
  elements.forEach((e,i)=>e.setAttribute('data-visual-node',String(i)));
  const snapshot = { nodes: elements.map((_,i)=>({id:String(i),rect:{x:0,y:i*100,width:100,height:20},style:{}})), occurrences: [] } as unknown as VisualSnapshot;
  return { document, mapped: new MappedView(map, document.body, snapshot) };
}

test('a small unnumbered icon follows the dropped section after retained editorial content',()=>{
 const {document,mapped}=view('<p data-funnel-block="keep">Delivery information</p><div><img src="/support.png"></div><p data-funnel-block="drop">Competitor contact details</p>',['keep','drop']);
 const img=document.querySelector('img')!;
 const metric=mapped.snapshot.nodes.find(n=>n.id===img.getAttribute('data-visual-node'))!;metric.rect.width=35;metric.rect.height=35;
 mapped.cut(n=>n===2);
 assert.equal(document.querySelector('img'),null);
 assert.match(document.body.textContent!,/Delivery information/);
});

test('cut removes obsolete text markers while retaining a nested rating and its translation', () => {
  const { document, mapped } = view('<span data-funnel-text="b61 b63 b61" data-funnel-text-b61="0" data-funnel-text-b63="2">Excellent <strong data-funnel-block="b62">4.7</strong> reviews</span>', ['b61', 'b62', 'b63']);
  mapped.cut(n => n !== 2);
  const result = parseHTML(document.documentElement.outerHTML).document;
  assert.equal(result.querySelector('[data-funnel-text]'), null);
  assert.equal(result.querySelector('[data-funnel-text-b61]'), null);
  applyBlock(result, { id: 'b62', source: '4.7', kind: 'html', section: 'rating' }, '4,7');
  assert.equal(result.querySelector('span')!.textContent, '4,7');
});

test('cut reindexes retained mixed text when an earlier child is removed', () => {
  const { document, mapped } = view('<p data-funnel-text="tail tail" data-funnel-text-tail="1"><strong data-funnel-block="drop">Remove</strong>Keep this text</p>', ['drop', 'tail']);
  mapped.cut(n => n === 1);
  const result = parseHTML(document.documentElement.outerHTML).document;
  assert.equal(result.querySelector('p')!.getAttribute('data-funnel-text-tail'), '0');
  assert.equal(result.querySelector('p')!.getAttribute('data-funnel-text'), 'tail');
  applyBlock(result, { id: 'tail', source: 'Keep this text', kind: 'html', section: 'rating', textNode: 1 }, 'Bewaar deze tekst');
  assert.equal(result.querySelector('p')!.textContent, 'Bewaar deze tekst');
});

test('successive composition passes keep repeated blocks tied to their original occurrence', () => {
  const { document } = view('<section><p data-funnel-block="repeat">Same</p></section><section><p data-funnel-block="repeat">Same</p></section><section><p data-funnel-block="repeat">Same</p></section>', ['repeat', 'repeat', 'repeat']);
  // Give each occurrence its distinct map entry, as in the actual capture.
  const map={digest:'capture',keys:['t:repeat#1','t:repeat#2','t:repeat#3']} as PageMap;
  document.querySelectorAll('[data-page-map-digest]').forEach(e=>e.removeAttribute('data-page-map-digest'));
  const snapshot={nodes:[],occurrences:[]} as unknown as VisualSnapshot;
  // Supply visible geometry so occurrence numbering distinguishes the three copies.
  document.querySelectorAll('p').forEach((e,i)=>e.setAttribute('data-visual-node',String(i)));
  (snapshot as any).nodes=[0,1,2].map(i=>({id:String(i),rect:{x:0,y:i*100,width:100,height:20},style:{}}));
  new MappedView(map,document.body,snapshot).cut(n=>n===1);
  const next=new MappedView(map,document.body,snapshot);
  assert.ok(next.get(2));assert.ok(next.get(3));assert.equal(next.get(1),undefined);
  next.cut(n=>n===2);
  assert.equal(document.querySelectorAll('p').length,1);
  assert.equal(document.querySelector('p')!.getAttribute('data-visual-node'),'2');
});

test('mixed inline ratings keep their original order and emphasis in a component paragraph', () => {
  const { mapped } = view('<span data-funnel-text="label tail" data-funnel-text-label="0" data-funnel-text-tail="2">Excellent <strong data-funnel-block="score">4.7</strong> reviews</span>', ['label','tail','score']);
  const copies=mapped.copyGroups([1,2,3]);
  assert.equal(copies.length,1);
  assert.equal(copies[0]!.textContent,'Excellent 4.7 reviews');
  assert.equal(copies[0]!.querySelector('strong')!.textContent,'4.7');
});

test('a hidden duplicate cannot keep an otherwise removed offer card alive', () => {
 const document=parseHTML('<html><body><p data-funnel-block="guarantee" data-visual-node="visible">Guarantee</p><section><p data-funnel-block="price" data-visual-node="price">Price</p><span data-funnel-block="guarantee" data-visual-node="hidden">Guarantee</span></section></body></html>').document;
 const snapshot:any={nodes:['visible','price','hidden'].map(id=>({id,rect:{x:0,y:0,width:100,height:20},style:{display:id==='hidden'?'none':'block'}})),occurrences:[]};
 const map={digest:'capture',keys:['t:guarantee#1','t:price#1']} as PageMap;
 new MappedView(map,document.body,snapshot).cut(n=>n===2);
 assert.equal(document.querySelector('section'),null);
 assert.equal(document.querySelector('p')!.textContent,'Guarantee');
});

test('bylines use the authoritative localized person in both viewports without changing dates', async () => {
 const {localizeByline}=await import('../backend/services/pageMap.js');
 const people=[{source:'Michelle D.',target:'Monique D.'}];
 assert.equal(localizeByline('Par Michelle D. | 14 juin 2025','<span>Door Maaike D. | 14 juni 2025</span>',people),'<span>Door Monique D. | 14 juni 2025</span>');
 assert.equal(localizeByline('A story about Michelle D.','A story about someone else',people),'A story about someone else');
});
