import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { captureVerificationPage, verifyPages } from '../backend/services/pageVerification.js';

test('verification screenshots retain the actual middle and bottom beyond 16384 pixels', async () => {
 const dir=await mkdtemp(path.join(os.tmpdir(),'tall-page-'));
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,javaScriptEnabled:false});
  const image=await sharp({create:{width:300,height:300,channels:3,background:'blue'}}).png().toBuffer();
  await page.setContent('<style>html{scroll-behavior:smooth}body{margin:0}section{height:10000px}</style><section style="background:red"></section><section style="background:green"></section><section style="background:blue"></section><img decoding="async" style="position:absolute;left:0;top:2300px;width:300px;height:300px" src="data:image/png;base64,'+image.toString('base64')+'">');
  const file=path.join(dir,'page.png');await captureVerificationPage(page,file);
  const meta=await sharp(file).metadata();assert.equal(meta.height,30000);assert.equal(meta.width,390);
  for(const [top,colour] of [[500,[255,0,0]],[2400,[0,0,255]],[18000,[0,128,0]],[29000,[0,0,255]]] as const){
   const pixel=await sharp(file).extract({left:10,top,width:1,height:1}).removeAlpha().raw().toBuffer();
   assert.deepEqual([...pixel],colour);
  }
 }finally{await browser.close();await rm(dir,{recursive:true,force:true});}
});

test('visual review uses the active playbook and reuses a verdict for unchanged rules', async () => {
 const root=await mkdtemp(path.join(os.tmpdir(),'funnel-playbook-'));
 try {
  await Promise.all([mkdir(path.join(root,'funnelish-library')),mkdir(path.join(root,'project'))]);
  const rulesFile=path.join(root,'funnelish-library','LICOES.md');
  const playbook=(rule:string)=>[
   '<!-- funnel-rules:shared -->','Preservar o template.','<!-- /funnel-rules:shared -->',
   '<!-- funnel-rules:review -->',rule,'<!-- /funnel-rules:review -->',
   'Caso antigo: nunca incluir esta lição na chamada.',
  ].join('\n');
  await writeFile(rulesFile,playbook('Confirmar o hero aprovado.'));
  const project=path.join(root,'project');
  await writeFile(path.join(project,'checkout.html'),'<html><body><p>Checkout</p></body></html>');
  const prompts:string[]=[];
  const options:Parameters<typeof verifyPages>[0]={
   root,project,id:'test',pages:[{competitor:1,page:'checkout',output:'checkout.html'}],
   assets:{},maps:{version:1,pages:{},people:[],notes:[]},captured:[],
   task:async prompt=>{prompts.push(prompt);return {result:{verdict:'ok',issues:[]},usage:null};},
   progress:async()=>{},
  };
  const first=await verifyPages(options);
  const cached=await verifyPages(options);
  assert.equal(first.status,'passed');
  assert.equal(first.rulesHash,cached.rulesHash);
  assert.equal(prompts.length,1);
  assert.match(prompts[0],/Confirmar o hero aprovado/);
  assert.doesNotMatch(prompts[0],/Caso antigo/);
  await writeFile(rulesFile,playbook('Confirmar o hero aprovado e os ícones da tabela.'));
  const updated=await verifyPages(options);
  assert.notEqual(updated.rulesHash,first.rulesHash);
  assert.equal(prompts.length,2);
  assert.match(prompts[1],/ícones da tabela/);
 } finally {await rm(root,{recursive:true,force:true});}
});
