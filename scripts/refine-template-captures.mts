import{captureOriginalSite}from'../backend/services/originalCapture.js';
import{readFile,writeFile}from'node:fs/promises';import path from'node:path';
const root=path.resolve('tmp/section4-visual-integration');
const templates=JSON.parse(await readFile('funnelish-library/auditoria-templates-louvidian/Templates/manifest.json','utf8'));
await Promise.all(['checkout','upsell-purchase'].map(async page=>{const job=templates.find((t:any)=>t.page===page),name='template-'+page,directory=path.join(root,name,new Date().toISOString().replace(/[:.]/g,'-'));console.log('Refining',page);const r=await captureOriginalSite(job.reference_url,{directory});await writeFile(path.join(root,name+'-latest.json'),JSON.stringify({name,url:job.reference_url,directory,status:r.report.status},null,2));console.log(page,r.report.views.desktop?.comparison?.ratio,r.report.views.mobile?.comparison?.ratio);}));
