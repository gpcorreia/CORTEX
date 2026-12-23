import {readFile,writeFile,mkdir} from 'node:fs/promises';
const project='projects/teeth-paste-nl-nl',file=project+'/funil/page-map.json';
const maps=JSON.parse(await readFile(file,'utf8'));
await mkdir('tmp/page-verification-repair',{recursive:true});
await writeFile('tmp/page-verification-repair/page-map-before-'+Date.now()+'.json',JSON.stringify(maps,null,2));
const map=maps.pages['1/advertorial'];
const note=map.texts.findIndex((t:string)=>t.startsWith('(The original makes a comparison'))+1;
if(note){
 for(const s of map.sections){s.items=s.items.filter((n:number)=>n!==note);s.texts=s.texts.filter((n:number)=>n!==note);}
 map.sections=map.sections.filter((s:any)=>s.items.length);
 map.sections.push({role:'junk',name:'Internal editorial note (verified against source)',items:[note],title:0,subtitle:0,texts:[],image:0,caption:0,reviews:[],faq:[]});
}
const person=maps.people.find((p:any)=>p.source==='Giovanni Moretti');
if(person)person.target='Jan de Vries';
await writeFile(file,JSON.stringify(maps,null,1));
