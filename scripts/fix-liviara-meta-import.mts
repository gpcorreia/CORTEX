import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,copyFile,rename} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DOMParser} from 'linkedom';
import {unzipEntries,zipEntries} from '../backend/services/adsExcel.js';

const file=path.resolve('projects/bladder-control-cream-nl-nl/ads/meta_ads.xlsx');
const before=await readFile(file),parts=unzipEntries(before);
const parse=(xml:Buffer|string)=>new DOMParser().parseFromString(xml.toString(),'text/xml');
function rows(entries:Map<string,Buffer>){
  const shared=entries.has('xl/sharedStrings.xml')?[...parse(entries.get('xl/sharedStrings.xml')!).querySelectorAll('si')].map(e=>e.textContent):[];
  return [...parse(entries.get('xl/worksheets/sheet1.xml')!).querySelectorAll('row')].map(row=>[...row.querySelectorAll('c')].map(c=>({ref:c.getAttribute('r')!,type:c.getAttribute('t'),value:c.getAttribute('t')==='s'?shared[Number(c.querySelector('v')?.textContent)]:c.querySelector('is')?.textContent??c.querySelector('v')?.textContent??''})));
}
const original=rows(parts),headers=original[0].map(c=>c.value);
assert.equal(headers.length,422);assert.equal(original.length,11);
const corrections:Record<string,string>={'Billing Event':'IMPRESSIONS','Creative Type':'Link Page Post Ad'};
for(const name of ['0733','0736']){
  const reference=rows(unzipEntries(await readFile(`agents/references/meta-ads/export_20261212_${name}.xlsx`)));
  assert.deepEqual(reference[0].map(c=>c.value),headers);
  for(const [header,value] of Object.entries(corrections)){
    const index=headers.indexOf(header);assert(index>=0);
    assert(reference.slice(1).every(row=>row[index].value===value),header+' must match both real reference exports');
  }
}
let xml=parts.get('xl/worksheets/sheet1.xml')!.toString('utf8');
const changed:{cell:string;header:string;before:string;after:string}[]=[];
for(const row of original.slice(1))for(const [header,value] of Object.entries(corrections)){
  const cell=row[headers.indexOf(header)];assert.equal(cell.type,'inlineStr');
  if(cell.value===value)continue;
  assert.equal(cell.value,'','Unexpected existing value; preserve and investigate');
  const pattern=new RegExp(`<c\\b[^>]*\\br="${cell.ref}"[^>]*>[\\s\\S]*?<\\/c>`);
  const match=xml.match(pattern);assert(match);
  const updated=match[0].replace(/(<t(?:\s[^>]*)?>)[\s\S]*?(<\/t>)/,`$1${value}$2`);
  assert.notEqual(updated,match[0]);xml=xml.replace(pattern,updated);
  changed.push({cell:cell.ref,header,before:cell.value,after:value});
}
parts.set('xl/worksheets/sheet1.xml',Buffer.from(xml));
const bytes=changed.length?zipEntries(parts):before;
const afterParts=unzipEntries(bytes),after=rows(afterParts);
for(const [name,data] of unzipEntries(before))if(name!=='xl/worksheets/sheet1.xml')assert(data.equals(afterParts.get(name)!),'Unrelated ZIP part changed: '+name);
for(let r=0;r<original.length;r++){
  assert.equal(after[r].length,original[r].length);
  assert.equal(new Set(after[r].map(c=>c.ref)).size,after[r].length);
  for(let c=0;c<original[r].length;c++){
    const expected=r>0&&corrections[headers[c]]?corrections[headers[c]]:original[r][c].value;
    assert.equal(after[r][c].value,expected,original[r][c].ref);
    assert.equal(after[r][c].type,original[r][c].type);
  }
}
const identity=headers.map((h,i)=>({header:h,index:i})).filter(c=>/page|instagram account|actor|story id|link object id/i.test(c.header));
for(const field of identity)assert(after.slice(1).every(r=>r[field.index].value===''),field.header+' must remain empty');
const hash=createHash('sha256').update(before).digest('hex');
const backup=path.join(path.dirname(file),'backups',`meta_ads-before-import-fix-${hash.slice(0,12)}.xlsx`);
if(changed.length){await mkdir(path.dirname(backup),{recursive:true});await copyFile(file,backup);await writeFile(file+'.tmp',bytes);await rename(file+'.tmp',file);}
assert((await readFile(file)).equals(bytes));
await mkdir('tmp/meta-ads-audit',{recursive:true});
const report={file,backup:changed.length?backup:null,ads:after.length-1,headers:headers.length,changed,identityFieldsEmpty:identity.map(c=>c.header),otherValuesPreserved:true,otherZipPartsPreserved:true,validatedByMetaImport:false};
await writeFile('tmp/meta-ads-audit/liviara-import-fix.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({file,ads:report.ads,changedCells:changed.length,values:corrections,identityFieldsEmpty:report.identityFieldsEmpty,otherValuesPreserved:true,backup:report.backup}));
