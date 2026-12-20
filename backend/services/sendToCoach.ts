import {coachSheet,type CoachSheet,type SheetCell,type SheetWrite} from '../configs/spreadsheets.js';
import {normalizeCompetitorUrl} from './productResearchCandidates.js';
import {postCoachScript} from '../configs/spreadsheets.js';
import {env} from '../configs/env.js';

export interface CoachCandidate {
 id:string;name:string;competitor_url:string;meta_ads_library_url:string|null;ad_started_on?:string|null;
 reach_value:number|null;market:string;summary:string;selection_reason:string;reach_scope?:string|null;
 advertiser_page_url?:string|null;
}
const columns=['Product name','Competitor store link','Competitor ad link','Live Since','Reach | AdSpend','Country','Competitor Ad Page'] as const;
const key=(s:unknown)=>String(s??'').toLowerCase().replace(/[^a-z0-9]/g,'');
function columnLetter(index:number) {let s='';for(let n=index+1;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;}
function urlKey(value:unknown) {try{return normalizeCompetitorUrl(String(value));}catch{return '';}}
export function coachValues(c:CoachCandidate):SheetCell[] {
 let since='';if(c.ad_started_on && Number.isFinite(Date.parse(c.ad_started_on)))since=new Date(c.ad_started_on).toLocaleDateString('en-GB',{timeZone:'UTC'});
 return [c.name,c.competitor_url,c.meta_ads_library_url??'',since,c.reach_value??'',c.market,c.advertiser_page_url??''];
}
export function coachPayload(c:CoachCandidate) {
 const values=coachValues(c);
 return Object.fromEntries(columns.map((name,i)=>[name,values[i]]));
}
// Serialize all coach sends in this server, including overlapping selections.
let queue:Promise<unknown>=Promise.resolve();
export function sendToCoach(candidates:CoachCandidate[],sheet:CoachSheet):ReturnType<typeof send>;
export function sendToCoach(candidates:CoachCandidate[]):Promise<{sentCount:number;skippedCount:number}>;
export function sendToCoach(candidates:CoachCandidate[],sheet?:CoachSheet) {
 const task=queue.then(()=> {
  if(!sheet && env.sheetsScriptUrl) {
   const products=candidates.map(coachPayload);
   return postCoachScript(products);
  }
  return send(candidates,sheet??coachSheet);
 });queue=task.catch(()=>{});return task;
}
async function send(candidates:CoachCandidate[],sheet:CoachSheet) {
 const snapshot=await sheet.read();
 const headerRow=snapshot.rows.findIndex(row=>row.some(v=>key(v)===key('Product name')));
 if(headerRow<0)throw Error('Não foi encontrado o cabeçalho Product name na spreadsheet.');
 const headers=snapshot.rows[headerRow];
 const indices=columns.map(name=>headers.findIndex(h=>key(h)===key(name)));
 // The existing coach template still labels its country column G as "Kolom 7".
 // Accept only this known legacy column; never guess an arbitrary empty column.
 if(indices[5]<0 && key(headers[6])==='kolom7')indices[5]=6;
 const missing=columns.filter((_,i)=>indices[i]<0);
 if(missing.length)throw Error(`Faltam colunas na spreadsheet: ${missing.join(', ')}.`);
 const existing=new Set(snapshot.rows.slice(headerRow+1).map(row=>urlKey(row[indices[1]])).filter(Boolean));
 const sent:{id:string;row:number}[]=[];const skipped:string[]=[];const writes:SheetWrite[]=[];
 let cursor=headerRow+1;
 for(const candidate of candidates) {
  const normalized=urlKey(candidate.competitor_url);
  if(existing.has(normalized)){skipped.push(candidate.id);continue;}
  while(cursor<snapshot.rowCount && indices.some(i=>{const value=snapshot.rows[cursor]?.[i];return value!=='' && value!==null && value!==undefined;}))cursor++;
  if(cursor>=snapshot.rowCount)throw Error('A spreadsheet não tem linhas vazias suficientes. Adiciona linhas e volta a enviar.');
  const row=cursor+1;const values=coachValues(candidate);
  values.forEach((value,i)=>{if(value!=='')writes.push({range:`'${snapshot.title.replace(/'/g,"''")}'!${columnLetter(indices[i])}${row}`,values:[[value]]});});
  sent.push({id:candidate.id,row});cursor++;existing.add(normalized);
 }
 if(writes.length)await sheet.write(writes);
 return {sent,skipped,sentCount:sent.length,skippedCount:skipped.length};
}
