/** Explicit user-requested replacement of Aurelo's Sales Page only. No Publish. */
import path from 'node:path';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { openFunnelish, closeFunnelish, isLoggedIn } from '../backend/services/funnelishBrowser.js';
import { captureToken, funnelishApi, getPage } from '../backend/services/funnelishApi.js';
import { funnelPageRefs, saveApprovedPages, type SaveRecord } from '../backend/services/funnelishSave.js';
import { readApprovedTranslation, getTranslationState } from '../backend/services/siteTranslation.js';
import { buildTranslationContext } from '../backend/services/translationContext.js';
import { loadLibrary } from '../backend/services/funnelishLibrary.js';
import { jobPaths } from '../backend/services/mediaJobs.js';
const id='6df79beca02c25f10dc103c4',funnel=1307910,pageId=5789066,step=4787670;
const root=process.cwd(),project=path.join(root,'projects/ear-cleaner-nl-nl'),dir=path.join(project,'run/sales-send-recovery-2026-12-23');
const mainFile=path.join(project,'funil/funnelish-save.json'),isolated=path.join(dir,'selective-save.json');
const json=async(file:string)=>JSON.parse(await readFile(file,'utf8'));
const write=async(file:string,value:unknown)=>writeFile(file,JSON.stringify(value,null,2));
await mkdir(dir,{recursive:true});
const phase=process.argv[2];assert.ok(['inspect','save'].includes(phase));
const approved=await readApprovedTranslation(id,jobPaths);
const session=await openFunnelish({root});
try {
 assert.ok(await isLoggedIn(session.page),'Sessão Funnelish expirada.');
 const api=funnelishApi(await captureToken(session));
 const refs=await funnelPageRefs(api,funnel),sales=refs.filter(r=>r.page==='content'&&!/shopify/i.test(r.name));
 assert.equal(sales.length,1);assert.equal(sales[0].pageId,pageId);assert.equal(sales[0].stepId,step);
 if(phase==='inspect'){
  const old=await json(mainFile);assert.equal(old.funnelId,funnel);
  assert.equal(await access(path.join(dir,'remote-before.json')).then(()=>true,()=>false),false,'Backup já existe: rever antes de repetir.');
  const snapshots=[];for(const ref of refs)snapshots.push({...ref,remote:await getPage(api,funnel,ref.stepId,ref.pageId)});
  await write(path.join(dir,'remote-before.json'),snapshots);await write(path.join(dir,'save-record-before.json'),old);
  console.log(JSON.stringify({funnel,sales:snapshots.filter(r=>r.page==='content').map(r=>({name:r.name,pageId:r.pageId,abPercent:r.abPercent,last:r.remote.last_revision_id,published:r.remote.published_revision_id})),backup:dir}));
 }else{
  const snapshots=await json(path.join(dir,'remote-before.json'));
  const reviewed=snapshots.find((r:any)=>r.pageId===pageId).remote;
  const current=await getPage(api,funnel,step,pageId);
  assert.equal(current.last_revision_id,reviewed.last_revision_id,'A página mudou depois do backup.');assert.equal(current.config,reviewed.config);assert.equal(current.published_revision_id,reviewed.published_revision_id);
  assert.equal(await access(isolated).then(()=>true,()=>false),false,'Envio seletivo já tentado: inspecionar revisão antes de repetir.');
  const old:SaveRecord=await json(mainFile);
  await write(isolated,{...old,approved:{fingerprint:approved.fingerprint,approvedAt:approved.approvedAt,competitor:1},pages:{},completedAt:null});
  const state=await getTranslationState(id,jobPaths),ctx=await buildTranslationContext(id,jobPaths);
  let result:SaveRecord;
  try {
   result=await saveApprovedPages(session,api,{projectPath:project,funnelId:funnel,recordFile:isolated,approved,assets:state!.assets,productName:ctx.compositionProduct.productName,brandColour:ctx.compositionProduct.colour,library:loadLibrary(root)},path.join(dir,'verification'),console.log,['content']);
  }finally{
   const partial:SaveRecord=await json(isolated);
   for(const [key,entry]of Object.entries(old.pages))if(entry.page!=='content')partial.pages[key]=entry;
   partial.completedAt=refs.every(r=>partial.pages[`${r.page}:${r.pageId}`]?.skipped||partial.pages[`${r.page}:${r.pageId}`]?.verification?.ok)?new Date().toISOString():null;
   await write(mainFile,partial);result=partial;
  }
  const saved=result!.pages[`content:${pageId}`];
  assert.ok(saved&&!saved.skipped&&saved.verification?.ok,'A Sales Page não passou na verificação.');
  const comparisons=[];
  for(const previous of snapshots){const now=await getPage(api,funnel,previous.stepId,previous.pageId);assert.equal(now.published_revision_id,previous.remote.published_revision_id,'Revisão publicada alterada.');if(previous.pageId!==pageId)assert.equal(now.last_revision_id,previous.remote.last_revision_id,'Outra página foi alterada.');comparisons.push({pageId:previous.pageId,publishedUnchanged:true,latest:now.last_revision_id,unchanged:previous.pageId===pageId?undefined:true});}
  await write(path.join(dir,'result.json'),{pageId,revision:saved.revision,editorUrl:saved.editorUrl,previewUrl:saved.previewUrl,verification:saved.verification,comparisons});
  const stateFile=path.join(root,'data/funnels',id+'.json'),monitor=await json(stateFile);
  monitor.saved={completedAt:result!.completedAt,approvedAt:result!.approved.approvedAt,pages:Object.values(result!.pages).map(p=>({name:p.name,revision:p.revision,ok:!!p.verification?.ok,skipped:p.skipped,editorUrl:p.editorUrl,previewUrl:p.previewUrl}))};
  monitor.updatedAt=new Date().toISOString();
  if(result!.completedAt){monitor.status='completed';monitor.message='Sales Page Aurelo gravada e verificada. Sem publicação.';monitor.finishedAt=monitor.updatedAt;}
  else monitor.message='Sales Page Aurelo gravada e verificada. Mantém-se a diferença de texto já registada no Checkout.';
  await write(stateFile,monitor);
  console.log(JSON.stringify({saved:true,pageId,revision:saved.revision,editorUrl:saved.editorUrl,previewUrl:saved.previewUrl,verified:true,published:false,otherPagesUnchanged:true}));
 }
}finally{await closeFunnelish(session);}
