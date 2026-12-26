import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
 const page=await browser.newPage();const errors=[];const writes=[];
 page.on('pageerror',e=>errors.push(e.message));
 const id='a'.repeat(24);
 const record={productName:'Existing product',inputs:{competitors:[{advertorialUrl:'https://example.com/article',salesPageUrl:'https://example.com/sales'}],createBrand:true,symbol:true,sameProduct:true,locale:'nl-NL',currency:'EUR',productImage:null,bundles:[{quantity:1,price:29.95,compareAtPrice:60},{quantity:3,price:39.95,compareAtPrice:120}]}};
 const view={productName:record.productName,locale:'nl-NL',currency:'EUR',createBrand:true,status:'pending_validation',progress:50,shopifyCsv:{status:'ready',message:'CSV Shopify criado em run/shopify-products.csv · 2 variantes · EUR'},stages:['Parâmetros','Download','Brand & Media','Translation','Funnels','Ads'].map((name,i)=>({id:i+1,name,status:'ready',description:''})),media:{status:'approved',summary:'Downloaded'},adsAccount:{currency:'EUR',timeZone:'Europe/Amsterdam'}};
 await page.route('http://workflow.test/**',async route=>{
  const u=new URL(route.request().url());
  if(route.request().method()==='POST') {writes.push({path:u.pathname,body:route.request().postDataJSON()});return route.fulfill({json:record});}
  if(u.pathname==='/api/inputs/'+id)return route.fulfill({json:record});
  if(u.pathname==='/api/status')return route.fulfill({json:{inputSchema:10}});
  if(u.pathname==='/api/workflows/'+id)return route.fulfill({json:view});
  if(u.pathname.includes('cortex-shell'))return route.fulfill({body:'',contentType:'text/javascript'});
  const file=u.pathname.startsWith('/workflows/')?'workflows.html':u.pathname.slice(1);
  try{return route.fulfill({body:await readFile('backend/public/'+file),contentType:file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript'});}catch{return route.fulfill({status:404});}
 });
 for(const width of [1440,390]) {
  await page.setViewportSize({width,height:900});await page.goto('http://workflow.test/workflows/'+id);
  await page.waitForFunction(()=>document.querySelector('#sales')?.value==='https://example.com/sales');
  assert.equal(await page.locator('[role=tab]').count(),6);
  assert.equal(await page.locator('#sales').isVisible(),true);
  assert.equal(await page.locator('#shopify-csv-status').textContent(),view.shopifyCsv.message);
  assert.equal(await page.locator('#shopify-csv-download').count(),0);
  assert.equal(await page.locator('[data-step-panel]:visible').count(),1);
  await page.locator('#sales').fill('https://example.com/edited');
  assert.match(await page.locator('#shopify-csv-status').textContent(),/Guarda os parâmetros/);
  await page.locator('[data-step="2"]').click();
  assert.equal(await page.locator('#sales').isVisible(),false);
  assert.equal(await page.locator('#workflow-step-2').isVisible(),true);
  for(const step of [3,4,5,6,1]) {
   await page.locator(`[data-step="${step}"]`).click();
   assert.equal(await page.locator('[data-step-panel]:visible').count(),1);
  }
  assert.equal(await page.locator('#sales').inputValue(),'https://example.com/edited');
  await page.locator('#add-competitor').click();
  await page.locator('#salesPageUrl-2').fill('https://other.example/sales');
  await page.locator('#save').click();
  await page.waitForFunction(()=>document.querySelector('#form-status')?.textContent.includes('Parâmetros guardados'));
  await page.waitForFunction(()=>document.querySelector('#shopify-csv-status')?.textContent.includes('CSV Shopify criado'));
  assert.equal(writes.at(-1).path,'/api/inputs/'+id);
  assert.equal(writes.at(-1).body.competitors.length,2);
  assert.equal(writes.at(-1).body.symbol,true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 assert.deepEqual(errors,[]);
 assert.equal(writes.every(x=>x.path==='/api/inputs/'+id),true);
 console.log('Workflow tabs: existing inputs, six panels, retained drafts, save, desktop/mobile passed. No workflow executed.');
}finally{await browser.close();}
