import {test}from'node:test';import assert from'node:assert/strict';
import{mkdtemp,writeFile,readFile,rm}from'node:fs/promises';import os from'node:os';import path from'node:path';import{createHash}from'node:crypto';import sharp from'sharp';
import{uploadLayoutImages}from'../backend/services/funnelishSave.js';import type{LayoutNode}from'../backend/services/funnelishLayout.js';import type{FunnelishApi}from'../backend/services/funnelishApi.js';

test('local SVGs upload as transparent PNGs, ignore a cached SVG URL and deduplicate by uploaded content',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'funnelish-svg-'));
 try{
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><circle cx="50" cy="25" r="20" fill="#4d6019"/></svg>';
  const file=path.join(dir,'logo.svg');await writeFile(file,svg);
  const src='/api/workflows/test/translation/assets/'+'a'.repeat(24);
  const node:LayoutNode={kind:'root',style:{desktop:{}},children:[{kind:'image',style:{desktop:{}},children:[],img:{src,alt:'Logo',width:100,height:50}},{kind:'custom',style:{desktop:{}},children:[],html:`<img src="${src}">`}]};
  const originalHash=createHash('sha256').update(svg).digest('hex');
  const cache:Record<string,string>={[`7:${originalHash}`]:'https://images.funnelish.com/old.svg'};
  let calls=0;
  const api={uploadImage:async(bytes:Buffer,name:string,mime:string,folder:number)=>{
   calls++;assert.match(name,/\.png$/);assert.equal(mime,'image/png');assert.equal(folder,7);
   const meta=await sharp(bytes).metadata();assert.equal(meta.format,'png');assert.equal(meta.hasAlpha,true);assert.ok(meta.width!<=1600&&meta.height!<=1600);assert.ok(Math.abs(meta.width!/meta.height!-2)<0.02);
   return 'https://images.funnelish.com/converted.png';
  }} as FunnelishApi;
  const resolve=await uploadLayoutImages(api,node,()=>file,cache,()=>{},7);
  assert.equal(resolve(src),'https://images.funnelish.com/converted.png');assert.equal(calls,1);
  const again=await uploadLayoutImages(api,node,()=>file,cache,()=>{},7);
  assert.equal(again(src),'https://images.funnelish.com/converted.png');assert.equal(calls,1);
  assert.equal(await readFile(file,'utf8'),svg);
 }finally{await rm(dir,{recursive:true,force:true});}
});
