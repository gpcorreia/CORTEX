import jwt from 'jsonwebtoken';
import {env} from './env.js';
import {config} from '../config.js';

export type SheetCell = string | number | boolean;
export interface SheetSnapshot { title: string; rowCount: number; rows: SheetCell[][]; }
export interface SheetWrite { range: string; values: SheetCell[][]; }
export interface CoachSheet { read(): Promise<SheetSnapshot>; write(data: SheetWrite[]): Promise<void>; }

export async function postCoachScript(
 products: Record<string,SheetCell>[],
 settings = {url:env.sheetsScriptUrl, token:env.sheetsScriptToken},
 transport:typeof fetch = fetch,
) {
 if(!settings.url || !settings.token)throw Object.assign(Error('Configura GOOGLE_SHEETS_SCRIPT_TOKEN no servidor com o mesmo valor de SECRET_TOKEN do Apps Script.'),{status:503});
 const url = new URL(settings.url);
 if(url.protocol!=='https:' || url.hostname!=='script.google.com' || !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname))throw Error('O URL do Apps Script deve ser um endereço HTTPS script.google.com/macros/s/…/exec.');
 const response=await transport(url.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:settings.token,products}),redirect:'follow',signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw Error(`O Apps Script respondeu ${response.status}. Confirma a implementação e o acesso a Qualquer pessoa.`);
 let result:unknown;
 try {result=await response.json();} catch {throw Error('O Apps Script não devolveu JSON. Confirma o URL /exec e as permissões da implementação.');}
 const data=result as {ok?:boolean;error?:string;sentCount?:number;skippedCount?:number}|null;
 if(!data || data.ok!==true) {
  if(data?.error==='Não autorizado.')throw Error('O token do servidor não corresponde ao SECRET_TOKEN do Apps Script.');
  if(typeof data?.error==='string' && data.error.trim())throw Error('Apps Script: '+data.error.replaceAll(settings.token,'[oculto]').slice(0,500));
  throw Error('O Apps Script não confirmou o envio. Confirma as propriedades do script, o separador e os cabeçalhos.');
 }
 const sentCount=data.sentCount, skippedCount=data.skippedCount;
 if(typeof sentCount!=='number' || typeof skippedCount!=='number' || !Number.isInteger(sentCount) || !Number.isInteger(skippedCount) || sentCount<0 || skippedCount<0 || sentCount+skippedCount!==products.length)throw Error('A confirmação do Apps Script está incompleta. Atualiza antes de voltar a enviar.');
 return {sentCount,skippedCount};
}

// Reuse the spreadsheet already used by the CSV reader. Credentials stay on the server.
export function spreadsheetId() {
 return env.sheetsSpreadsheetId || /\/d\/([^/]+)/.exec(config.sheetUrl)?.[1] || '';
}
let token: {value:string;expires:number} | undefined;
async function accessToken() {
 if (!env.sheetsClientEmail || !env.sheetsPrivateKey) throw Object.assign(new Error('Configura GOOGLE_SHEETS_CLIENT_EMAIL e GOOGLE_SHEETS_PRIVATE_KEY e partilha a spreadsheet com essa conta como Editor.'),{status:503});
 if(token && token.expires>Date.now()+60000)return token.value;
 let assertion: string;
 try { assertion=jwt.sign({scope:'https://www.googleapis.com/auth/spreadsheets'},env.sheetsPrivateKey,{algorithm:'RS256',issuer:env.sheetsClientEmail,audience:'https://oauth2.googleapis.com/token',expiresIn:3600}); }
 catch { throw Error('A chave privada de Google Sheets é inválida.'); }
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(15000)});
 const data=await response.json() as {access_token?:string;expires_in?:number};
 if(!response.ok || !data.access_token)throw Error('Google Sheets: não foi possível autenticar a conta de serviço.');
 token={value:data.access_token,expires:Date.now()+(data.expires_in??3600)*1000};return token.value;
}
async function request<T>(suffix:string,body?:unknown):Promise<T> {
 const authorization=await accessToken();
 const response=await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId())}${suffix}`,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${authorization}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error(`Google Sheets respondeu ${response.status}. Confirma a permissão de Editor, o ID e o nome do separador.`);
 return response.json() as Promise<T>;
}
export const coachSheet:CoachSheet={
 async read() {
  const metadata=await request<{sheets:{properties:{title:string;gridProperties:{rowCount:number}}}[]}>('?fields=sheets.properties');
  const sheet=env.sheetsTabName ? metadata.sheets.find(s=>s.properties.title===env.sheetsTabName):metadata.sheets[0];
  if(!sheet)throw Error('O separador configurado não existe na spreadsheet.');
  const title=sheet.properties.title;
  const data=await request<{values?:SheetCell[][]}>(`/values/${encodeURIComponent("'"+title.replace(/'/g,"''")+"'")}?valueRenderOption=FORMULA`);
  return {title,rowCount:sheet.properties.gridProperties.rowCount,rows:data.values??[]};
 },
 async write(data) {
  const result=await request<{responses?:{updatedData?:{values?:SheetCell[][]}}[]}>('/values:batchUpdate',{valueInputOption:'RAW',data,includeValuesInResponse:true});
  if(result.responses?.length!==data.length || result.responses.some((r,i)=>JSON.stringify(r.updatedData?.values)!==JSON.stringify(data[i].values)))throw Error('A confirmação da escrita na spreadsheet ficou incompleta. Atualiza antes de voltar a enviar.');
 }
};
