import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';

for(const countryHeader of ['Country','Kolom 7'])test(`script accepts ${countryHeader}, chooses row 47, preserves coach cells and deduplicates`,async()=>{
 const headers=['Worth testing?','Product name','Competitor store link','Competitor ad link','Live Since','Reach | AdSpend','Country','Comments','Competitor Ad Page','TESTED'];
 headers[6]=countryHeader;
 const rows:Array<Array<string|number|boolean>>=Array.from({length:963},()=>Array(10).fill(''));
 rows[0]=headers;
 for(let i=1;i<45;i++){rows[i][1]='Existing';rows[i][2]=`https://example.com/${i}`;}
 rows[45][8]='https://facebook.com/existing-page';
 for(let i=45;i<962;i++)rows[i][9]=false;
 rows[46][7]='Reserved coach comment';
 const writes:{row:number;column:number}[]=[];
 const sheet={getDataRange:()=>({getValues:()=>rows.map(r=>[...r]),getFormulas:()=>rows.map(r=>r.map(()=>''))}),getMaxRows:()=>rows.length,insertRowsAfter:()=>{throw Error('Should use existing empty row');},getRange:(row:number,column:number)=>({setNumberFormat(){return this;},setValue(value:string|number){writes.push({row,column});rows[row-1][column-1]=value;},getValue(){return rows[row-1][column-1];}})};
 const context={PropertiesService:{getScriptProperties:()=>({getProperty:(key:string)=>({SECRET_TOKEN:'test-token',SPREADSHEET_ID:'test-sheet',SHEET_NAME:'Product Validation'}[key])})},SpreadsheetApp:{openById:()=>({getSheetByName:()=>sheet}),flush(){}},LockService:{getScriptLock:()=>({waitLock(){},hasLock:()=>true,releaseLock(){}})},ContentService:{MimeType:{JSON:'json'},createTextOutput:(text:string)=>({setMimeType:()=>text})}};
 const source=await readFile(new URL('../scripts/google-apps-script-coach.gs',import.meta.url),'utf8');
 const product={'Product name':'Test insoles','Competitor store link':'https://example.com/new-product','Reach | AdSpend':0,Country:'NL',Comments:'DO NOT SEND'};
 const result=runInNewContext(source+'\ndoPost('+JSON.stringify({postData:{contents:JSON.stringify({token:'test-token',products:[product]})}})+')',context);
 assert.deepEqual(JSON.parse(result),{ok:true,sentCount:1,skippedCount:0});
 assert.equal(rows[46][6],'NL');
 assert.equal(writes.every(cell=>cell.row===47 && ![1,8,10].includes(cell.column)),true);
 assert.equal(rows[46][7],'Reserved coach comment');assert.equal(rows[46][9],false);
 const priorWrites=writes.length;
 const second=runInNewContext(source+'\ndoPost('+JSON.stringify({postData:{contents:JSON.stringify({token:'test-token',products:[product]})}})+')',context);
 assert.deepEqual(JSON.parse(second),{ok:true,sentCount:0,skippedCount:1});
 assert.equal(writes.length,priorWrites);
});
