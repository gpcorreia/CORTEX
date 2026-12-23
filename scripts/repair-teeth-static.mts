import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {imageSignature,assignResults} from '../backend/services/imageMatch.js';
import {approveBrand,getBrandState} from '../backend/services/branding.js';
const id='850959881a205b64e7a094a2',project=path.resolve('projects/teeth-paste-nl-nl'),file=path.resolve('data/branding',id+'.json');
const state=JSON.parse(await readFile(file,'utf8'));
await mkdir('tmp/page-verification-repair',{recursive:true});
await writeFile('tmp/page-verification-repair/branding-'+Date.now()+'.json',JSON.stringify(state,null,2));
const assets=state.selection.filter((a:any)=>!a.animated&&!a.generatedSource&&a.output);
const originals=assets.map((a:any)=>a.output);
const sources=await Promise.all(assets.map((a:any)=>imageSignature(path.join(project,a.source))));
const results=await Promise.all(assets.map((a:any)=>imageSignature(path.join(project,a.output)).catch(()=>null)));
const matches=assignResults(sources,results);
for(const [i,a] of assets.entries()) {
 const match=matches[i];
 if(match&&match.score>.90){a.output=originals[match.index];a.status='completed';delete a.error;}
 else {
  const bytes=await readFile(path.join(project,a.source));
  if(createHash('sha256').update(bytes).digest('hex')!==a.hash)throw Error('Backup diferente: '+a.path);
  await copyFile(path.join(project,a.source),path.join(project,a.path));
  a.status='pending';delete a.output;a.error='Resultado anterior sem correspondência com o original.';
 }
}
await writeFile(file,JSON.stringify(state,null,2));
console.log('Pendentes',assets.filter((a:any)=>a.status==='pending').map((a:any)=>a.path));
await approveBrand(id,state.bundleQuantities,undefined,undefined,true);
const timer=setInterval(async()=>{const s=await getBrandState(id);if(s&&!['queued','adapting'].includes(s.status)){clearInterval(timer);console.log(s.status,s.message)}},2000);
