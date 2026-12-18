import {captureOriginalSite} from '../backend/services/originalCapture.js';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve('tmp/section4-visual-integration');await mkdir(root,{recursive:true});
const library=path.resolve('funnelish-library/auditoria-templates-louvidian/Templates');
const manifest=JSON.parse(await readFile(path.join(library,'manifest.json'),'utf8'));
const jobs=[...manifest.map((m:any)=>({name:'template-'+m.page,url:m.reference_url})),{name:'manual-advertorial',url:'https://www.louvidian.com/liviara/advertorial'},{name:'manual-content',url:'https://www.louvidian.com/liviara/product'}];
let index=0;
await Promise.all([0,1].map(async()=>{while(index<jobs.length){const job=jobs[index++];
 const pointer=path.join(root,job.name+'-latest.json');try{const old=JSON.parse(await readFile(pointer,'utf8'));const m=JSON.parse(await readFile(path.join(old.directory,'manifest.json'),'utf8'));if(m.views.desktop?.comparison&&m.views.mobile?.comparison){console.log('Reusing',job.name);continue;}}catch{}
 const directory=path.join(root,job.name,new Date().toISOString().replace(/[:.]/g,'-'));console.log('Capturing',job.name,directory);
 try{const r=await captureOriginalSite(job.url,{directory});await writeFile(pointer,JSON.stringify({name:job.name,url:job.url,directory,status:r.report.status},null,2));if(r.capture)await writeFile(path.join(directory,'editorial-derived.json'),JSON.stringify(r.capture));console.log('Captured',job.name,JSON.stringify({status:r.report.status,desktop:r.report.views.desktop?.comparison?.ratio,mobile:r.report.views.mobile?.comparison?.ratio,limitations:r.report.limitations}));}catch(e){console.log('FAILED',job.name,String(e));await writeFile(pointer,JSON.stringify({...job,directory,error:String(e)},null,2));}
}}));
