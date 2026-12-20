import assert from 'node:assert/strict';
import {test} from 'node:test';
import {postCoachScript} from '../backend/configs/spreadsheets.js';
const settings={url:'https://script.google.com/macros/s/test/exec',token:'test-only-secret'};
const products=[{'Product name':'Example','Competitor store link':'https://example.com','Reach | AdSpend':0}];
test('Apps Script uses JSON POST, follows Google redirects and validates counts',async()=>{
 let calls=0;
 const transport:typeof fetch=async (url,options)=>{
  calls++;assert.equal(url,settings.url);assert.equal(options?.method,'POST');assert.equal(options?.redirect,'follow');
  assert.deepEqual(JSON.parse(String(options?.body)),{token:settings.token,products});
  return Response.json({ok:true,sentCount:1,skippedCount:0});
 };
 assert.deepEqual(await postCoachScript(products,settings,transport),{sentCount:1,skippedCount:0});assert.equal(calls,1);
});
test('Apps Script retains the actual sheet error and redacts the server token',async()=>{
 await assert.rejects(postCoachScript(products,settings,async()=>Response.json({ok:false,error:'Coluna em falta: Country'})),/Coluna em falta: Country/);
 await assert.rejects(postCoachScript(products,settings,async()=>Response.json({ok:false,error:settings.token})),error=>error instanceof Error && !error.message.includes(settings.token) && error.message.includes('[oculto]'));
});
test('Apps Script refuses a missing token before making any request',async()=>{
 let called=false;
 await assert.rejects(postCoachScript(products,{...settings,token:''},async()=>{called=true;return Response.json({});}),/SCRIPT_TOKEN/);
 assert.equal(called,false);
});
test('Apps Script handles HTTP 200 errors, login HTML and invalid confirmation without retry',async()=>{
 for(const response of [Response.json({ok:false,error:'Não autorizado.'}),new Response('<html>Google sign in</html>'),Response.json({ok:true,sentCount:0,skippedCount:0}),new Response('',{status:403})]) {
  let calls=0;await assert.rejects(postCoachScript(products,settings,async()=>{calls++;return response;}));assert.equal(calls,1);
 }
});
