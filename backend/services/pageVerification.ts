import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {parseHTML} from 'linkedom';
import {isDropped,type PageMap,type PageMapFile} from './pageMap.js';
import {localProjectFile} from './funnelPreview.js';
import {readFunnelRules} from './funnelRules.js';
import type {TokenUsage,codexTask} from './codexTask.js';
import {chromium, type Page} from 'playwright';
import express from 'express';
import type {CapturedPage} from './funnelCapture.js';
import sharp from 'sharp';
import {pageItems} from './pageReader.js';

export const VERIFICATION_VERSION=1;
const SCREENSHOT_VERSION=4;

/** Chromium can repeat the top of a very tall page at its texture limit.
 * Capture small scrolled tiles so the reviewer sees the actual bottom too. */
export async function captureVerificationPage(page: Page, file: string) {
 const paint = async () => {
  await page.evaluate(async () => {
  await Promise.all([...document.images].filter(i => {const r=i.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight;}).map(i=>i.decode().catch(()=>undefined)));
  });
  // Verification disables page scripts: requestAnimationFrame callbacks can
  // remain suspended there. Allow Chromium to paint from outside that realm.
  await page.waitForTimeout(100);
 };
 await paint();
 const size=await page.evaluate(()=>({width:innerWidth,viewportHeight:innerHeight,height:Math.max(document.documentElement.scrollHeight,document.body.scrollHeight)}));
 if(size.height<=14000){await page.screenshot({path:file,fullPage:true,animations:'disabled'});return;}
 const layers: {input:Buffer;left:number;top:number}[]=[];
 for(let y=0;y<size.height;y+=size.viewportHeight){
  const top=await page.evaluate(y=>{window.scrollTo({top:y,left:0,behavior:'instant'});return window.scrollY;},y);
  await paint();
  const shot=await page.screenshot({animations:'disabled',scale:'css'});
  const input=await sharp(shot).extract({left:0,top:y-top,width:size.width,height:Math.min(size.viewportHeight,size.height-y)}).png().toBuffer();
  layers.push({input,left:0,top:y});
 }
 await sharp({create:{width:size.width,height:size.height,channels:3,background:'#fff'},limitInputPixels:false}).composite(layers).png().toFile(file);
 await page.evaluate(()=>window.scrollTo(0,0));
}
export interface VerificationIssue {page:string;view:string;kind:string;detail:string}
export interface VerificationReport {version:number;status:'passed'|'failed';hashes:Record<string,string>;assetHashes:Record<string,string>;mapHash:string;rulesHash?:string;issues:VerificationIssue[];screenshots:string[];usage:TokenUsage|null;checkedAt:string}
type Preview={competitor:number;page:string;output:string};
export const digest=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex');

/** Coverage is checked by source block IDs, never translated word counts. */
export function inspectMappedPage(html:string,map:PageMap,page:string,sourceViews?:Map<string,string>):VerificationIssue[]{
 const d=parseHTML(html).document,issues:VerificationIssue[]=[];
 for(const view of ['desktop','mobile']){
  const root=d.querySelector(`[data-visual-layout="${view}"]`)||d.body;
  const ids=new Set<string>();
  for(const e of root.querySelectorAll('[data-funnel-block],[data-funnel-text]')){
   if(e.closest('[data-hidden-template-sample]'))continue;
   for(const id of [e.getAttribute('data-funnel-block'),...(e.getAttribute('data-funnel-text')||'').split(/\s+/)])if(id)ids.add(id);
  }
  const required=new Set(map.sections.filter(s=>!isDropped(s.role)).flatMap(s=>s.items).filter(n=>map.kinds[n-1]==='text'&&map.texts[n-1]?.length>=40));
  required.add(map.title);
  for(const n of required){
   const key=map.keys[n-1];if(!key?.startsWith('t:'))continue;
   const sourceView=sourceViews?.get(key);
   if(sourceView && sourceView!=='both' && sourceView!==view)continue;
   const id=key.slice(2,key.lastIndexOf('#'));
   if(!ids.has(id))issues.push({page,view,kind:'missing-content',detail:`Item ${n}: ${map.texts[n-1]}`});
  }
  const expected=map.sections.filter(s=>s.role==='reviews').reduce((n,s)=>n+s.reviews.length,0);
  if(page==='content'&&expected){
   const cards=root.querySelectorAll('[data-library-adapted="reviews"] [data-review-source]');
   if(cards.length!==expected)issues.push({page,view,kind:'reviews',detail:`Library: ${cards.length}/${expected} comentários.`});
  }
 }
 return issues;
}

/** Testable, hash-bound gate. Any later HTML change invalidates the report. */
export async function assertPageVerification(project:string,pages:Preview[]){
 const report:VerificationReport=JSON.parse(await readFile(path.join(project,'funil/page-verification.json'),'utf8'));
 if(report.version!==VERIFICATION_VERSION||report.status!=='passed')throw Error('A verificação das páginas ainda tem erros por corrigir.');
 for(const p of pages)if(digest(await readFile(localProjectFile(project,p.output)))!==report.hashes[p.output])throw Error('As páginas mudaram depois da verificação. Gera e verifica novamente.');
 for(const [file,hash]of Object.entries(report.assetHashes))if(digest(await readFile(localProjectFile(project,file)))!==hash)throw Error('Uma imagem mudou depois da verificação. Verifica novamente.');
 if(digest(JSON.stringify(JSON.parse(await readFile(path.join(project,'funil/page-map.json'),'utf8'))))!==report.mapHash)throw Error('O mapa mudou depois da verificação.');
}

export async function verifyPages(options:{root:string;project:string;id:string;pages:Preview[];assets:Record<string,string>;maps:PageMapFile;captured:CapturedPage[];task:typeof codexTask;progress:(message:string)=>Promise<unknown>}){
 const {root,project,pages,assets,maps}=options;
 const rules=await readFunnelRules(root,'review');
 const dir=path.join(project,'funil/verification');await mkdir(dir,{recursive:true});
 const report:VerificationReport={version:VERIFICATION_VERSION,status:'failed',hashes:{},assetHashes:{},mapHash:digest(JSON.stringify(maps)),rulesHash:digest(rules),issues:[],screenshots:[],usage:null,checkedAt:new Date().toISOString()};
 for(const file of new Set(Object.values(assets)))report.assetHashes[file]=digest(await readFile(localProjectFile(project,file)));
 const sources:any[]=[{compositionPolicy:'The semantic map deliberately excludes competitor navigation, urgency, hero, bundle selectors, contact, footer, sidebar, popup, sticky and junk. The sales body must retain the sections listed below; our template hero and parameter-driven Checkout replace competitor purchase selectors. Do not require excluded competitor bundles or their prices on the sales body. Empty leftover shells are defects.'}];
 for(const p of pages){
  const html=await readFile(localProjectFile(project,p.output),'utf8');report.hashes[p.output]=digest(html);
  const map=maps.pages[`${p.competitor}/${p.page}`];
  if(map){
   const capture=options.captured.find(c=>c.competitor===p.competitor&&c.page===p.page);
   const sourceViews=capture?.capture.visualArchive
    ? new Map((await pageItems(capture,project,options.id)).map(item=>[item.key,item.view]))
    : undefined;
   report.issues.push(...inspectMappedPage(html,map,p.page,sourceViews));sources.push({competitor:p.competitor,page:p.page,title:map.texts[map.title-1],sections:map.sections.filter(s=>!isDropped(s.role)).map(s=>({role:s.role,name:s.name,texts:s.items.filter(n=>map.kinds[n-1]==='text').map(n=>map.texts[n-1]),reviews:s.reviews.map(r=>({name:map.texts[r.name-1]||r.nameText,text:r.texts.map(n=>map.texts[n-1])}))}))});
  }
 }
 const save=()=>writeFile(path.join(project,'funil/page-verification.json'),JSON.stringify(report,null,2));
 if(report.issues.length){await save();throw Error('Verificação: '+report.issues.slice(0,4).map(i=>`${i.page}/${i.view}: ${i.detail}`).join(' · '));}
 await options.progress('A verificar as seis páginas em desktop e mobile.');
 const app=express();
 app.get('/preview/:competitor/:page',async(req,res)=>{const p=pages.find(p=>String(p.competitor)===req.params.competitor&&p.page===req.params.page);if(!p)return res.sendStatus(404);res.type('html').send(await readFile(localProjectFile(project,p.output),'utf8'));});
 app.get('/api/workflows/:id/translation/assets/:key',(req,res)=>{const file=assets[req.params.key];if(req.params.id!==options.id||!file)return res.sendStatus(404);res.sendFile(localProjectFile(project,file));});
 app.use(express.static(path.join(root,'backend/public')));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+(server.address() as any).port;
 let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const p of pages)for(const view of ['desktop','mobile']){
   const context=await browser.newContext({viewport:{width:view==='desktop'?1200:390,height:900},deviceScaleFactor:1,javaScriptEnabled:false});
   const page=await context.newPage();
   await page.route('**/*',route=>{const r=route.request();if(r.url().startsWith(base)||['image','font','stylesheet'].includes(r.resourceType()))return route.continue();return route.abort();});
   await page.goto(`${base}/preview/${p.competitor}/${p.page}`,{waitUntil:'load',timeout:60000});
   // tsx preserves nested function names using this helper. Evaluate supplies
   // a fresh browser realm, so install the harmless identity helper there.
   await page.evaluate('globalThis.__name = (fn) => fn');
   await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.complete?Promise.resolve():new Promise<void>(r=>{i.onload=()=>r();i.onerror=()=>r();setTimeout(r,5000)})));});
   const errors=await page.evaluate(()=>{
    const shown=(e:Element)=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>2&&r.height>2&&s.display!=='none'&&s.visibility!=='hidden'&&!e.closest('[data-hidden-template-sample]')};
    const broken=[...document.images].filter(i=>shown(i)&&!i.naturalWidth).map(i=>'Imagem indisponível: '+i.getAttribute('src'));
    const cards=[...document.querySelectorAll('[data-review-source]')].filter(shown).map(e=>({text:(e.textContent||'').trim(),photos:[...e.querySelectorAll('img')].filter(shown).map(i=>({src:i.getAttribute('src'),width:i.naturalWidth,height:i.naturalHeight}))}));
    const overflowElements=[...document.querySelectorAll('body *')].filter(shown).filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+5||r.left < -5}).slice(0,30).map(e=>({tag:e.tagName,cls:e.className,node:e.getAttribute('data-visual-node'),rect:{x:e.getBoundingClientRect().x,width:e.getBoundingClientRect().width}}));
    return {broken,overflow:document.documentElement.scrollWidth>innerWidth+5,overflowElements,cards};
   });
   for(const detail of errors.broken)report.issues.push({page:p.page,view,kind:'broken-image',detail});
   if(errors.overflow)report.issues.push({page:p.page,view,kind:'overflow',detail:'A página excede a largura do ecrã.'});
   const shot=path.join(dir,`${p.competitor}-${p.page}-${view}.png`);await captureVerificationPage(page,shot);report.screenshots.push(shot);
   await writeFile(shot+'.json',JSON.stringify(errors,null,2));await context.close();
  }
 }finally{await browser?.close();await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()));}
 if(report.issues.length){await save();throw Error('Verificação no browser: '+report.issues.slice(0,4).map(i=>`${i.page}/${i.view}: ${i.detail}`).join(' · '));}
 // Compact image evidence: no DOM/CSS dump and no translation rerun.
 const sheets:string[]=[];
 const sourceShots=options.captured.filter(p=>p.capture.visualArchive).map(p=>path.join(p.capture.visualArchive!,'mobile/original.png'));
 for(const [shotIndex,shot] of [...report.screenshots.filter(s=>/-(advertorial|content)-mobile/.test(s)),...sourceShots].entries()){
  const meta=await sharp(shot,{limitInputPixels:false}).metadata();
  const width=390,height=Math.round(meta.height!*width/meta.width!),column=1600;
  const bytes=await sharp(shot,{limitInputPixels:false}).resize(width,height).png().toBuffer();
  const count=Math.ceil(height/column);
  for(let start=0;start<count;start+=5){
   const size=Math.min(5,count-start),out=path.join(dir,`${shotIndex<2?'result':'source'}-${shotIndex}-sheet-${start}.jpg`);
   const layers=await Promise.all(Array.from({length:size},async(_,i)=>({input:await sharp(bytes,{limitInputPixels:false}).extract({left:0,top:(start+i)*column,width,height:Math.min(column,height-(start+i)*column)}).png().toBuffer(),left:i*(width+8),top:0})));
   await sharp({create:{width:size*(width+8),height:Math.min(column,height),channels:3,background:'#eee'}}).composite(layers).jpeg({quality:80}).toFile(out);sheets.push(out);
  }
 }
 await options.progress('O agente está a comparar o resultado com o conteúdo e os componentes do concorrente.');
 // GIFs may be on different frames at capture time. The review cache follows
 // immutable inputs, not screenshot bytes, so it never pays twice for a loop.
 const evidenceHash=digest(JSON.stringify({version:VERIFICATION_VERSION,screenshots:SCREENSHOT_VERSION,hashes:report.hashes,assets:report.assetHashes,maps,rules:report.rulesHash}));
 const answerFile=path.join(dir,'agent-'+evidenceHash+'.json');
 let answer:any;
 try{answer=JSON.parse(await readFile(answerFile,'utf8'));}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 if(!answer){
  const prompt = [
   'Review the completed localized pages against the competitor screenshots and source map.',
   'Apply these active construction rules. Report only concrete defects with page and evidence. Do not edit files.',
   rules,
   'The sheets contain consecutive mobile-page columns. result=generated page, source=competitor.',
   'Attachments in order: ' + JSON.stringify(sheets.map(s=>path.basename(s))),
   'Source and adaptation policy: ' + JSON.stringify(sources),
   'Deterministic findings: ' + JSON.stringify(report.issues),
   'Return JSON with verdict ok/fix and issues [{page,view,kind,detail}].',
  ].join('\n\n');
  const response=await options.task(prompt,dir,path.join(root,'agents/references/page-verification.schema.json'),false,undefined,sheets,10);
  answer=response.result;report.usage=response.usage;await writeFile(answerFile,JSON.stringify(answer,null,2));
 }
 if(!answer||!['ok','fix'].includes(answer.verdict)||!Array.isArray(answer.issues))throw Error('Resposta de verificação inválida.');
 report.issues.push(...answer.issues);
 if(answer.verdict==='fix'&&!answer.issues.length)report.issues.push({page:'all',view:'all',kind:'review',detail:'O agente pediu correção sem fornecer os detalhes.'});
 report.status=report.issues.length?'failed':'passed';await save();
 if(report.status!=='passed')throw Error('Verificação encontrou erros: '+report.issues.slice(0,4).map(i=>`${i.page}: ${i.detail}`).join(' · '));
 return report;
}
