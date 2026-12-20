import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const browser = await chromium.launch({headless:true,channel:'chrome'});
try {
 const page = await browser.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const candidate={id:'candidate-1',name:'ReliveX Magnetic Insoles',category:'Foot Care / Wellness',market:'NL',reach_value:584664,reach_scope:'ad',ad_active:true,ad_started_on:'2026-01-07',researched_at:'2026-12-13',image_url:null,summary:'Product summary',selection_reason:'Long-running ad with substantial EU reach.',competitor_url:'https://example.com/product',sales_page_url:null,meta_ads_library_url:'https://facebook.com/ads/library/',angles:[],evidence:[]};
 const requests=[];const coachPayloads=[];
 await page.route('http://research.test/**',async route=>{
  const u=new URL(route.request().url());requests.push(u.pathname);
  if(u.pathname==='/api/product-research/send-to-coach'){coachPayloads.push(route.request().postDataJSON());return route.fulfill({json:{sentCount:1,skippedCount:0}});}
  if(u.pathname==='/api/research')return route.fulfill({json:{products:[{id:'a'.repeat(24),name:'Approved product',approved:true,tested:false,fields:{}}]}});
  if(u.pathname==='/api/status')return route.fulfill({json:{inputSchema:6}});
  if(u.pathname.startsWith('/api/inputs/'))return route.fulfill({json:null});
  if(u.pathname.startsWith('/api/workflows/'))return route.fulfill({json:{productName:'Approved product',parametersPending:true}});
  if(u.pathname.startsWith('/api/')) return route.fulfill({json:{candidates:[candidate]}});
  if(u.pathname.includes('cortex-shell'))return route.fulfill({body:'',contentType:'text/javascript'});
  const file=u.pathname==='/research'?'index.html':u.pathname.startsWith('/workflows/')?'workflows.html':u.pathname.slice(1);
  try {return route.fulfill({body:await readFile('backend/public/'+file),contentType:file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript'});}catch{return route.fulfill({status:404});}
 });
 for(const width of [1440,390]) {
  await page.setViewportSize({width,height:900});await page.goto('http://research.test/research');
  await page.locator('.discovery-card').waitFor();
  assert.equal(await page.getByText('Preparar workflow',{exact:true}).count(),0);
  assert.equal(await page.locator('#inputs').count(),0);
  await page.getByRole('checkbox').check();
  assert.equal(await page.locator('#agent-send').isEnabled(),true);
  await page.locator('#agent-send').click();
  await page.waitForFunction(()=>document.querySelector('#agent-notice')?.textContent.includes('1 enviados'));
  assert.deepEqual(coachPayloads.at(-1),{candidateIds:[candidate.id]});
  assert.equal(await page.getByRole('checkbox').isChecked(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 assert.equal(requests.includes('/api/research'),false);
 await page.goto('http://research.test/workflows/'+'a'.repeat(24));
 await page.locator('#parameter-panel').waitFor();
 assert.equal(await page.locator('#advertorial').count(),1);
 assert.equal(await page.locator('#sales').count(),1);
 assert.equal(await page.locator('#add-competitor').count(),1);
 assert.equal(await page.locator('#branding').count(),1);
 assert.deepEqual(errors,[]);
 console.log('Daily research: desktop/mobile, selection, no workflow form, no spreadsheet requests passed.');
} finally { await browser.close(); }
