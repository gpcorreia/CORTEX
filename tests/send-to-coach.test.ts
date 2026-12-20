import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sendToCoach,coachValues,coachPayload,type CoachCandidate} from '../backend/services/sendToCoach.js';
import type {CoachSheet,SheetSnapshot,SheetWrite} from '../backend/configs/spreadsheets.js';
const headers=['Worth testing?','Product name','Competitor store link','Competitor ad link','Live Since','Reach | AdSpend','Country','Comments','Competitor Ad Page','TESTED'];
const product:CoachCandidate={id:'one',name:'ReliveX',competitor_url:'https://example.com/product',meta_ads_library_url:'https://facebook.com/ads/library/?id=123',reach_value:584664,market:'NL',summary:'Summary',selection_reason:'Reason',reach_scope:'ad',ad_started_on:null};
function fixture(rows:SheetSnapshot['rows']) {
 const snapshot:SheetSnapshot={title:"Coach's list",rowCount:50,rows};
 const calls:SheetWrite[][]=[];
 const sheet:CoachSheet={async read(){return structuredClone(snapshot);},async write(data){calls.push(data);for(const cell of data){const match=/!([A-Z]+)(\d+)$/.exec(cell.range)!;const col=[...match[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;const row=Number(match[2])-1;snapshot.rows[row]??=[];snapshot.rows[row][col]=cell.values[0][0];}}};
 return {sheet,calls,snapshot};
}
test('coach send writes selected columns to first product-free rows and skips formula/occupied rows',async()=>{
 const f=fixture([headers,['yes','Existing','https://existing.example'],[],['','','','','','','','','Other data'],['','=IF(1,"","")']]);
 const result=await sendToCoach([product,{...product,id:'two',competitor_url:'https://second.example/product'}],f.sheet);
 assert.deepEqual(result.sent,[{id:'one',row:3},{id:'two',row:6}]);
 assert.equal(f.snapshot.rows[2][1],'ReliveX');
 assert.equal(f.snapshot.rows[2][5],584664);
 assert.equal(f.snapshot.rows[2][0],undefined);
 assert.equal(f.snapshot.rows[2][9],undefined);
 assert.equal(f.calls[0].some(c=>/!A\d|!J\d/.test(c.range)),false);
 assert.match(f.calls[0][0].range,/^'Coach''s list'!/);
 const duplicate=await sendToCoach([product],f.sheet);
 assert.equal(duplicate.skippedCount,1);assert.equal(f.calls.length,1);
});
test('legacy Kolom 7 is accepted only in the known country column G',async()=>{
 const legacy=[...headers];legacy[6]='Kolom 7';const f=fixture([legacy,[]]);
 await sendToCoach([product],f.sheet);assert.equal(f.snapshot.rows[1][6],'NL');
 const wrong=[...legacy];wrong[6]='Unrelated';wrong[7]='Kolom 7';const invalid=fixture([wrong,[]]);
 await assert.rejects(sendToCoach([product],invalid.sheet),/Country/);assert.equal(invalid.calls.length,0);
});
test('coach mapping retains zero reach, leaves unknown fields empty, and preserves literal text',()=>{
 const row=coachValues({...product,name:'=literal',reach_value:0});
 assert.equal(row.length,7);assert.equal(row[0],'=literal');assert.equal(row[3],'');assert.equal(row[4],0);assert.equal(row[6],'');
 assert.equal(Object.hasOwn(coachPayload(product),'Comments'),false);
 assert.equal(coachValues({...product,reach_value:null})[4],'');
});
test('missing headers and exhausted capacity fail before any external write',async()=>{
 const f=fixture([['Product name']]);await assert.rejects(sendToCoach([product],f.sheet),/Faltam colunas/);assert.equal(f.calls.length,0);
 const full=fixture([headers,['','occupied']]);full.snapshot.rowCount=2;await assert.rejects(sendToCoach([product],full.sheet),/linhas vazias/);assert.equal(full.calls.length,0);
});
test('coach checkboxes and comments do not push sends to the bottom and are never overwritten',async()=>{
 const f=fixture([headers,['','Existing','https://existing.example'],['','','','','','','','Coach note','',false]]);
 const result=await sendToCoach([product],f.sheet);
 assert.equal(result.sent[0].row,3);
 assert.equal(f.snapshot.rows[2][7],'Coach note');assert.equal(f.snapshot.rows[2][9],false);
 assert.equal(f.calls[0].some(c=>/![AHJ]\d/.test(c.range)),false);
});
test('concurrent sends serialize and deduplicate, including a retry after an uncertain write',async()=>{
 const f=fixture([headers]);const results=await Promise.all([sendToCoach([product],f.sheet),sendToCoach([product],f.sheet)]);
 assert.equal(results[0].sentCount,1);assert.equal(results[1].skippedCount,1);
 const uncertain=fixture([headers]);const write=uncertain.sheet.write;
 uncertain.sheet.write=async data=>{await write(data);throw Error('timeout after commit');};
 await assert.rejects(sendToCoach([product],uncertain.sheet),/timeout/);
 assert.equal((await sendToCoach([product],uncertain.sheet)).skippedCount,1);
});
