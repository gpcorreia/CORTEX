import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {inspectMappedPage,assertPageVerification,digest,VERIFICATION_VERSION} from '../backend/services/pageVerification.js';
import type {PageMap} from '../backend/services/pageMap.js';
const map:PageMap={digest:'capture',keys:['t:title#1','t:review#1','t:faq9#1'],texts:['The real selling promise','A genuine long customer comment about the source product that must remain.','The ninth FAQ answer contains essential information and must remain.'],kinds:['text','text','text'],title:1,headings:[],sections:[{role:'reviews',name:'Reviews',items:[2],title:0,subtitle:0,texts:[],image:0,caption:0,reviews:[{name:0,nameText:'Name',texts:[2],photo:0}],faq:[]},{role:'faq',name:'FAQ',items:[3],title:0,subtitle:0,texts:[],image:0,caption:0,reviews:[],faq:[]}],hero:{title:1,price:0,cta:0,caption:0,usps:[],review:[],reviewer:'',rating:'',reviewCount:'',image:0,gallery:[]},customerCount:''};
test('verification detects a lost FAQ and reviews outside the Library on both viewports',()=>{
 const issues=inspectMappedPage('<html><body><h1 data-funnel-block="title">Translated title</h1><p data-funnel-block="review">Translated review</p></body></html>',map,'content');
 assert.equal(issues.filter(i=>i.kind==='missing-content').length,2);
 assert.equal(issues.filter(i=>i.kind==='reviews').length,2);
});
test('a hidden template marker does not count as preserved source content',()=>{
 const issues=inspectMappedPage('<body><h1 data-funnel-block="title">Title</h1><div data-hidden-template-sample><p data-funnel-block="faq9">Wrong sample</p></div></body>',map,'content');
 assert.ok(issues.some(i=>i.detail.includes('Item 3')));
});
test('verification binds approval to exact HTML, images and source map',async()=>{
 const project=await mkdtemp(path.join(os.tmpdir(),'page-quality-'));
 try{
  await mkdir(path.join(project,'funil'),{recursive:true});
  const pages=[{competitor:1,page:'content',output:'funil/page.html'}];
  const html='<p>Approved</p>',image='original image',maps={version:1,pages:{'1/content':map}};
  await writeFile(path.join(project,'funil/page.html'),html);await writeFile(path.join(project,'image.webp'),image);
  await writeFile(path.join(project,'funil/page-map.json'),JSON.stringify(maps));
  const report={version:VERIFICATION_VERSION,status:'passed',hashes:{'funil/page.html':digest(html)},assetHashes:{'image.webp':digest(image)},mapHash:digest(JSON.stringify(maps))};
  await writeFile(path.join(project,'funil/page-verification.json'),JSON.stringify(report));
  await assertPageVerification(project,pages);
  await writeFile(path.join(project,'image.webp'),'swapped image');
  await assert.rejects(assertPageVerification(project,pages),/imagem mudou/);
  await writeFile(path.join(project,'image.webp'),image);await writeFile(path.join(project,'funil/page.html'),'<p>Changed</p>');
  await assert.rejects(assertPageVerification(project,pages),/páginas mudaram/);
 }finally{await rm(project,{recursive:true,force:true});}
});

test('coverage respects source viewport variants and still detects a missing visible variant',()=>{
 const variantMap:PageMap={...map,keys:['t:title#1','t:desktop#1','t:mobile#1'],texts:['The real selling promise','This customer introduction is visible only in the desktop source layout.','A different customer introduction is visible only in the mobile source layout.'],sections:[{...map.sections[1],items:[2,3]}]};
 const views=new Map([['t:title#1','both'],['t:desktop#1','desktop'],['t:mobile#1','mobile']]);
 const html='<body><div data-visual-layout="desktop"><h1 data-funnel-block="title">Title</h1><p data-funnel-block="desktop">Desktop introduction</p></div><div data-visual-layout="mobile"><h1 data-funnel-block="title">Title</h1><p data-funnel-block="mobile">Mobile introduction</p></div></body>';
 assert.deepEqual(inspectMappedPage(html,variantMap,'content',views),[]);
 const missing=inspectMappedPage(html.replace('data-funnel-block="mobile"',''),variantMap,'content',views);
 assert.equal(missing.length,1);
 assert.equal(missing[0].view,'mobile');
 assert.match(missing[0].detail,/Item 3/);
});
