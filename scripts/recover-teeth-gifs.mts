// Recovery for the interrupted Teeth Paste run. Originals and prior outputs stay intact.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {translateAnimations} from '../backend/services/animationText.js';
const root=process.cwd(), project=path.join(root,'projects/teeth-paste-nl-nl');
const stateFile=path.join(root,'data/branding/850959881a205b64e7a094a2.json');
const state=JSON.parse(await readFile(stateFile,'utf8'));
await mkdir(path.join(root,'tmp/gif-recovery'),{recursive:true});
await writeFile(path.join(root,'tmp/gif-recovery/branding-before-'+Date.now()+'.json'),JSON.stringify(state,null,2),{flag:'wx'});
const words=[
 ['La crema copre solo la superficie','De crème bedekt alleen het oppervlak'],
 ...Array.from({length:7},(_,i)=>[`Dopo ${i} ore`,`Na ${i} uur`]),
 ['Crema adesiva','Kleefcrème'],['Spazio vuoto','Lege ruimte'],
 ['Lo spazio vuoto resta sotto la crema','De lege ruimte blijft onder de crème'],
 ['La saliva scioglie la crema: la protesi si muove','Speeksel lost de crème op: de prothese beweegt'],
];
for(const a of state.selection.filter((a:any)=>a.animated&&!a.generatedSource)){
 if(a.path.includes('06604') && !await readFile(path.join(project,a.path.replace(/\.gif$/,'-branded-r1-recovered.gif'))).then(()=>true,()=>false)){
  const target=a.path.replace(/\.gif$/,'-branded-r1-recovered.gif');
  let call=0;
  const result=await translateAnimations({files:[{source:path.join(project,a.source),target:path.join(project,target)}],workDir:path.join(root,'tmp/gif-recovery',path.basename(a.path)),locale:'nl-NL',brand:'Dentiva',schemas:{boxes:'',states:''},task:async()=>{
   call++;
   return {usage:null,result:call===1?{animations:[{n:1,brandVisible:false,boxes:[{left:0,top:0,right:1000,bottom:90},{left:15,top:815,right:295,bottom:902},{left:680,top:834,right:995,bottom:908},{left:0,top:915,right:1000,bottom:1000}]}]}:{states:words.map(([source,translation],i)=>({n:i+1,source,translation}))}};
  }});
  if(!result.done.size) throw Error(JSON.stringify([...result.skipped]));
  a.output=target;a.status='completed';delete a.error;
 }
 if(a.path.includes('06604')) {a.output=a.path.replace(/\.gif$/,'-branded-r1-recovered.gif');a.status='completed';delete a.error;}
 // Restore each variant's original motion and timing. Reuse only translated
 // caption strips from the completed donor, selected by elapsed animation time.
 if(!a.path.includes('06604')) {
  const donor=path.join(project,a.output), dm=await sharp(donor,{animated:true}).metadata();
  const src=path.join(project,a.source), sm=await sharp(src,{animated:true}).metadata();
  const delays=sm.delay!, ends:number[]=[];let total=0;
  for(const d of dm.delay!){total+=d;ends.push(total);}
  const sourceTotal=delays.reduce((x:number,y:number)=>x+y,0);
  const width=600,height=Math.round((sm.pageHeight!/sm.width!)*width);
  const frames:Buffer[]=[];let time=0;
  for(let f=0;f<sm.pages!;f++){
   const donorTime=(time+delays[f]/2)/sourceTotal*total;
   const index=Math.max(0,ends.findIndex(t=>t>donorTime));
   const translated=await sharp(donor,{page:index,pages:1}).resize(width,height).png().toBuffer();
   const boxes=[{left:0,top:0,width,height:Math.round(height*.092)},
    {left:0,top:Math.round(height*.914),width,height:height-Math.round(height*.914)}];
   if(!a.path.includes('0b351')) boxes.push({left:0,top:Math.round(height*.81),width:Math.round(width*.30),height:Math.round(height*.10)},
    {left:Math.round(width*.68),top:Math.round(height*.83),width:width-Math.round(width*.68),height:Math.round(height*.08)});
   const layers=await Promise.all(boxes.map(async b=>({input:await sharp(translated).extract(b).png().toBuffer(),left:b.left,top:b.top})));
   frames.push(await sharp(src,{page:f,pages:1}).resize(width,height).composite(layers).png().toBuffer());time+=delays[f];
  }
  const target=a.path.replace(/\.gif$/,'-branded-r1-recovered.gif');
  const bytes=await sharp(frames,{join:{animated:true}}).gif({delay:delays,loop:sm.loop,keepDuplicateFrames:true}).toBuffer();
  await writeFile(path.join(project,target),bytes,{flag:'wx'});a.output=target;a.status='completed';delete a.error;
 }
 // Compress complete animations, keeping frame delays and loop.
 const input=path.join(project,a.output);
 let bytes=await readFile(input), meta=await sharp(bytes,{animated:true}).metadata();
 if(bytes.length>7*1024*1024){
  const target=a.output.replace(/\.gif$/,'-7mb.gif');
  let width=meta.width!;
  while(bytes.length>7*1024*1024){width=Math.floor(width*.9);bytes=await sharp(input,{animated:true}).resize({width}).gif({keepDuplicateFrames:true}).toBuffer();}
  await writeFile(path.join(project,target),bytes,{flag:'wx'});a.output=target;
 }
 const out=await sharp(bytes,{animated:true}).metadata();
 const src=await sharp(path.join(project,a.source),{animated:true}).metadata();
 if(out.pages!==src.pages||JSON.stringify(out.delay)!==JSON.stringify(src.delay)||out.loop!==src.loop)throw Error('Animation changed: '+a.path);
 console.log(a.path,out.pages,bytes.length,a.output);
}
state.status='completed';state.message='Branding e imagens selecionadas concluídos.';state.updatedAt=new Date().toISOString();delete state.runnerPid;
await writeFile(stateFile,JSON.stringify(state,null,2));
