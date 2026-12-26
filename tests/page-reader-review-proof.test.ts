import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validatePageMap } from '../backend/services/pageReader.js';

test('page reader output schema requires every declared field in strict structured output', async () => {
  const schema = JSON.parse(await readFile(new URL('../agents/references/page-map.schema.json', import.meta.url), 'utf8'));
  function check(node: any, location: string) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'object') {
      assert.equal(node.additionalProperties, false, location);
      assert.deepEqual([...(node.required ?? [])].sort(), Object.keys(node.properties ?? {}).sort(), location);
    }
    for (const [key, value] of Object.entries(node)) {
      if (Array.isArray(value)) value.forEach((item, index) => check(item, `${location}.${key}[${index}]`));
      else if (value && typeof value === 'object') check(value, `${location}.${key}`);
    }
  }
  check(schema, 'page-map');
});

test('review proof read from an image survives map validation, without accepting invented or invalid figures', () => {
  const items = [
    {key:'t:title#1',kind:'text' as const,text:'Article title'},
    {key:'i://example/summary.png#1',kind:'image' as const,text:''},
    {key:'t:name#1',kind:'text' as const,text:'Alice'},
    {key:'t:body#1',kind:'text' as const,text:'A complete customer review, retaining every detail about this product.'},
  ].map(item=>({...item,hidden:false,rect:{x:0,y:0,width:300,height:50}}));
  const raw={title:1,headings:[1],hero:{},sections:[
    {role:'article_header',name:'Article',ranges:[{from:1,to:1}],title:1},
    {role:'reviews',name:'Reviews',ranges:[{from:2,to:4}],image:2,rating:'4,8',reviewCount:'12.523+',reviews:[{name:3,nameText:'Alice',texts:[4],photo:0}]},
  ]};
  const valid=validatePageMap(raw,items,'advertorial','digest');
  assert.deepEqual(valid.errors,[]);
  assert.equal(valid.map.sections[1].rating,'4,8');
  assert.equal(valid.map.sections[1].reviewCount,'12.523+');
  raw.sections[1].rating='99';
  raw.sections[1].reviewCount='<script>';
  const invalid=validatePageMap(raw,items,'advertorial','digest').map;
  assert.equal(invalid.sections[1].rating,undefined);
  assert.equal(invalid.sections[1].reviewCount,undefined);
  raw.sections[1].rating='4,8';raw.sections[1].reviewCount='12.523+';
  const withoutImage=items.map((item,i)=>i===1?{...item,kind:'text' as const}:item);
  const unsupported=validatePageMap(raw,withoutImage,'advertorial','digest').map;
  assert.equal(unsupported.sections[1].rating,undefined);
  assert.equal(unsupported.sections[1].reviewCount,undefined);
});
