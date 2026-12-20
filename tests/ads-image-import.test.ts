import{test}from'node:test';import assert from'node:assert/strict';import{mkdtemp,mkdir,writeFile,readFile,rm}from'node:fs/promises';import os from'node:os';import path from'node:path';import sharp from'sharp';
import{importAdsGeneratedImage}from'../backend/services/ads.service.js';
test('Ads accepts its assigned generated folder but rejects input files and sibling folders',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'ads-import-')),work=path.join(root,'work');
 try{
  await mkdir(path.join(work,'generated'),{recursive:true});await mkdir(path.join(work,'generated-other'));
  const image=await sharp({create:{width:80,height:100,channels:3,background:'green'}}).png().toBuffer();
  const output=path.join(root,'final.webp'),source=path.join(work,'generated','result.png');await writeFile(source,image);
  await importAdsGeneratedImage(source,output,work);assert.equal((await sharp(await readFile(output)).metadata()).format,'webp');
  for(const file of [path.join(work,'source.png'),path.join(work,'generated-other','result.png')]){await writeFile(file,image);await assert.rejects(importAdsGeneratedImage(file,path.join(root,'rejected.webp'),work),/diretório de imagens geradas/);}
  await assert.rejects(importAdsGeneratedImage(source,output,work),{code:'EEXIST'});
 }finally{await rm(root,{recursive:true,force:true});}
});
