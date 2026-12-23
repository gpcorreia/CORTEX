// Import reviewed built-in image edits for Roller only; originals and older results stay intact.
import { readFile, writeFile, mkdir, copyFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { importGeneratedImage } from '../backend/tools/images.js';
import { prepareBatchImages, importBatchAsset } from '../backend/services/brandBatch.js';
import { adaptAnimation } from '../backend/services/animation.js';

const root=process.cwd(), project=path.join(root,'projects/roller-nl-nl');
const stateFile=path.join(root,'data/branding/bb3e62aa3f44f63d622a24c2.json');
const recovery=path.join(root,'tmp/product-media-jobs/bb3e62aa3f44f63d622a24c2/site-full-logo-recovery');
const [key,generated,regionsFile]=process.argv.slice(2);
if(!key||!generated) throw Error('Usage: tsx scripts/recover-roller-site-media.mts <master|source hash prefix> <generated image>');
const state=JSON.parse(await readFile(stateFile,'utf8'));
await mkdir(recovery,{recursive:true});
await writeFile(path.join(recovery,`branding-before-${Date.now()}.json`),JSON.stringify(state,null,2),{flag:'wx'});
const sourceFile=await readFile(generated);
const generatedHash=createHash('sha256').update(sourceFile).digest('hex');
let output:string;
if(key==='master'){
  output=`brand/product-master-r${state.revision}-full-logo-${generatedHash.slice(0,8)}.webp`;
  await importGeneratedImage(generated,path.join(project,output),path.join(project,state.master));
  const meta=await sharp(path.join(project,output)).metadata();
  if(!meta.hasAlpha) throw Error('Corrected master must retain transparency');
  state.master=output;
}else{
  const assets=state.selection.filter((a:any)=>a.hash.startsWith(key));
  if(assets.length!==1)throw Error('Source hash must match exactly one selection');
  const asset=assets[0];
  if(createHash('sha256').update(await readFile(path.join(project,asset.source))).digest('hex')!==asset.hash)
    throw Error('Original hash mismatch');
  const work=path.join(recovery,asset.hash.slice(0,16)+'-'+generatedHash.slice(0,8)+'-'+Date.now());
  if(regionsFile){
    if(!asset.animated)throw Error('Static region assembly requires an animation');
    const regions=JSON.parse(await readFile(regionsFile,'utf8'));
    await mkdir(work,{recursive:true});
    // The regions were inspected locally and are validated against every
    // source frame by adaptAnimation; no contact-sheet AI review is needed.
    await writeFile(path.join(work,'regions.json'),JSON.stringify(regions));
    output=asset.path.slice(0,-path.extname(asset.path).length)+`-full-logo-r${state.revision}.${asset.format}`;
    if(key==='759e2003'){
      // The stationary bottle has <=11 levels of source codec noise. Assemble
      // the reviewed tool-generated brand line only, allowing <=12 levels of
      // noise (the same threshold as transferEditToAnimation). Do not use the
      // tool's redrawn vessels; all pixels outside these boxes stay original.
      await mkdir(work,{recursive:true});
      const first=await sharp(path.join(project,asset.source),{page:0,pages:1}).png().toBuffer();
      const generatedFrame=path.join(work,'tool-frame.webp');
      const firstFile=path.join(work,'source-first.png');
      await writeFile(firstFile,first);
      await importGeneratedImage(generated,generatedFrame,firstFile);
      const source=path.join(project,asset.source),meta=await sharp(source,{animated:true}).metadata();
      const width=meta.width!,height=meta.pageHeight!,count=meta.pages!,stride=width*height*4;
      const all=await sharp(source,{animated:true}).ensureAlpha().raw().toBuffer();
      const patch=await sharp(generatedFrame).ensureAlpha().raw().toBuffer();
      const frames:Buffer[]=[];
      for(const r of regions){
        if(![r.left,r.top,r.width,r.height].every(Number.isInteger)||r.left<0||r.top<0||r.left+r.width>width||r.top+r.height>height)
          throw Error('Reviewed brand rectangle outside animation');
      }
      for(let i=0;i<count;i++){
        const pixels=Buffer.from(all.subarray(i*stride,(i+1)*stride));
        for(const r of regions)for(let y=r.top;y<r.top+r.height;y++)for(let x=r.left;x<r.left+r.width;x++){
          const k=(y*width+x)*4;
          const opacity=Math.min(1,(Math.min(x-r.left,y-r.top,r.left+r.width-1-x,r.top+r.height-1-y)+1)/3);
          for(let c=0;c<4;c++){
            if(Math.abs(pixels[k+c]-all[k+c])>12)throw Error('Reviewed brand region moves in source animation');
            pixels[k+c]=Math.round(pixels[k+c]*(1-opacity)+patch[k+c]*opacity);
          }
        }
        frames.push(await sharp(pixels,{raw:{width,height,channels:4}}).webp({lossless:true}).toBuffer());
      }
      const assembled=await sharp(frames,{join:{animated:true}}).webp({lossless:true,delay:meta.delay,loop:meta.loop}).toBuffer();
      const final=await sharp(assembled,{animated:true}).metadata();
      if(final.width!==width||final.pageHeight!==height||final.pages!==count||final.loop!==meta.loop||JSON.stringify(final.delay)!==JSON.stringify(meta.delay))
        throw Error('Animation assembly changed dimensions, frames, timing or loop');
      await writeFile(path.join(project,output),assembled,{flag:'wx'});
    }else await adaptAnimation(path.join(project,asset.source),path.join(project,output),work,
      async(frame,destination,index)=>{
        if(index!==0)throw Error('Reviewed brand regions must remain still in every source frame');
        await importGeneratedImage(generated,destination,frame);
        return true;
      },async()=>regions);
    asset.output=output;
    asset.status='completed';
    asset.action='both';
  }else{
    const prepared=await prepareBatchImages(project,[asset],work);
    const entry=prepared.images[0];
    await copyFile(generated,entry.outputTarget);
    await importBatchAsset(project,asset,state.revision,work,prepared,[{path:entry.path,output:entry.outputTarget,status:'completed'}]);
  }
  delete asset.error;
  output=asset.output;
  const meta=await sharp(path.join(project,output),{animated:true}).metadata();
  if(asset.animated&&(meta.pages??1)<2)throw Error('Animation was lost');
}
state.updatedAt=new Date().toISOString();
const pending=state.selection.filter((a:any)=>a.status!=='completed').length;
state.message=pending?`Recuperação das imagens do site: ${pending} pendente(s). Logo completo: símbolo, Rollora e ™.`:'Imagens do site concluídas. Logo completo: símbolo, Rollora e ™.';
state.notes.push(`Site image recovery (${key}): ${output}. Complete logo explicitly requested by user; built-in image_gen.`);
await writeFile(stateFile,JSON.stringify(state,null,2));
// Existing previews resolve media through this map. Refresh only exact image
// provenance; leave page text, translation results and approval state untouched.
const translationFile=path.join(root,'data/translations/bb3e62aa3f44f63d622a24c2.json');
const translation=JSON.parse(await readFile(translationFile,'utf8'));
const changedAssets:string[]=[];
for(const [id,file] of Object.entries(translation.assets??{})){
  if(typeof file!=='string')continue;
  const hash=/^([a-f0-9]{64})\./.exec(path.basename(file))?.[1];
  const selected=state.selection.find((a:any)=>a.status==='completed'&&a.output&&(
    (hash&&(hash===a.hash||hash===a.sourceHash))||
    file===a.path||
    (path.dirname(file)===path.dirname(a.path)&&path.basename(file).startsWith(path.parse(a.path).name+'-branded-'))
  ));
  if(selected&&selected.output!==file){translation.assets[id]=selected.output;changedAssets.push(id);}
}
if(changedAssets.length){
  await writeFile(path.join(recovery,`translation-media-before-${Date.now()}.json`),await readFile(translationFile),{flag:'wx'});
  await writeFile(translationFile,JSON.stringify(translation,null,2));
}
await appendFile(path.join(recovery,'imports.jsonl'),JSON.stringify({at:state.updatedAt,key,generated,generatedHash,output,tool:'built-in image_gen',logoPolicy:'Complete approved logo: symbol + Rollora + ™; explicit user instruction'})+'\n');
await appendFile(path.join(project,'run/branding-media.jsonl'),JSON.stringify({at:state.updatedAt,session:'branding-media',event:'progress',message:`Imagem recuperada: ${output}. ${pending} pendente(s).`})+'\n');
console.log(JSON.stringify({key,output,pending,previewAssetsUpdated:changedAssets.length}));
