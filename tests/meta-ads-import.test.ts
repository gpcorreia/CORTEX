import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser} from 'linkedom';
import {inspectMetaTemplates,metaRows,writeMetaWorkbook,unzipEntries} from '../backend/services/adsExcel.js';
import {parseAdsStrategy} from '../backend/services/adsStrategy.js';

test('Meta import fills billing and creative enums from the real exports while leaving all advertiser identities empty',async()=>{
 const headers=await inspectMetaTemplates(['0733','0736'].map(n=>`agents/references/meta-ads/export_20261212_${n}.xlsx`));
 const blocks=parseAdsStrategy('# 1, 2\nCTA: Learn More\nH: Example\nPT:\nExample copy.\nEND_AD');
 const rows=metaRows(headers,blocks,{startDate:'2027-01-15',startTime:'00:00',dailyBudget:'100',websiteUrl:'https://example.com/advertorial'},'Example',['NL']);
 const identities=['Campaign Page ID','Link Object ID','Place Page Set ID','Story ID','Instagram Account ID','Instagram Account ID (New)','App Destination Page ID','Use Page as Actor'];
 for(const row of rows){
  assert.equal(row[headers.indexOf('Billing Event')],'IMPRESSIONS');
  assert.equal(row[headers.indexOf('Creative Type')],'Link Page Post Ad');
  for(const name of identities){assert(headers.includes(name));assert.equal(row[headers.indexOf(name)],'',name);}
 }
 const bytes=writeMetaWorkbook(headers,rows),xml=unzipEntries(bytes).get('xl/worksheets/sheet1.xml')!;
 const saved=new DOMParser().parseFromString(xml.toString('utf8'),'text/xml');
 const savedRows=[...saved.querySelectorAll('row')].map(r=>[...r.querySelectorAll('c')].map(c=>c.querySelector('t')?.textContent??''));
 assert.deepEqual(savedRows,[headers,...rows]);
 assert.equal(headers.length,422);assert.equal(savedRows.length,3);
});
