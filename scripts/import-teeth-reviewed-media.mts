import {readFile,writeFile,copyFile}from'node:fs/promises';
import path from'node:path';
import {createHash}from'node:crypto';
import {importGeneratedImage}from'../backend/tools/images.js';
const project=path.resolve('projects/teeth-paste-nl-nl'),file=path.resolve('data/branding/850959881a205b64e7a094a2.json');
const state=JSON.parse(await readFile(file,'utf8'));
const definitions=[
 {page:'advertorial',hash:'d0726188d46e4fd0b3c89b1730db84598ffd8ff33159869168ac313ab2253e78',generated:'/Users/goncalo.correia/.codex/generated_images/01a29874-ad91-7521-9964-58564954c975/exec-35d94db8-c084-46a7-b3e9-b36ee2f6f235.png',prompt:'Translate only the Italian apple-photo caption to Bijt weer vol vertrouwen; preserve photo.'},
 {page:'content',hash:'fbdebcaab5c6b6672c6e5517f0a13c54f7c76758d387485d93fe5a9b6b7c19a2',generated:'/Users/goncalo.correia/.codex/generated_images/01a29874-ad91-7521-9964-58564954c975/exec-04d5557d-d6c4-4d96-ac78-c6f0785e327c.png',prompt:'Translate only PRIMA to VOOR and DOPO to NA; preserve photographs.'}
];
for(const item of definitions){
 const capture=JSON.parse(await readFile(path.join(project,'funil/copy/competitor-1',item.page,'page.json'),'utf8'));
 const archive=path.resolve(project,capture.visualArchive),manifest=JSON.parse(await readFile(path.join(archive,'manifest.json'),'utf8'));
 const resource=manifest.resources.find((r:any)=>r.sha256===item.hash);
 if(!resource)throw Error('Missing source provenance: '+item.hash);
 const original=path.join(archive,'resources',item.hash+'.webp');
 const bytes=await readFile(original);
 if(createHash('sha256').update(bytes).digest('hex')!==item.hash)throw Error('Source hash mismatch');
 const source=item.page+'/copy/selected-'+item.hash.slice(0,24)+'.webp';
 await writeFile(path.join(project,source),bytes,{flag:'wx'});
 const output=item.page+'/generator/review-'+item.hash.slice(0,16)+'-nl-r1.webp';
 await importGeneratedImage(item.generated,path.join(project,output),original,[path.dirname(item.generated)]);
 state.selection.push({path:item.page+'/generator/review-'+item.hash.slice(0,16)+'.webp',source,hash:item.hash,sourceHash:item.hash,sourceUrls:[resource.url],format:'webp',animated:false,action:'translate',status:'completed',output});
}
state.updatedAt=new Date().toISOString();await writeFile(file,JSON.stringify(state,null,2));
await writeFile(path.join(project,'run/media-review-r1.json'),JSON.stringify({tool:'built-in image_gen',definitions},null,2));
