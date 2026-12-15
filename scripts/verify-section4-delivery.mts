import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';

const root=path.resolve('tmp/section4-visual-integration');
const base='http://127.0.0.1:1006';
const pages=['advertorial','content','checkout','upsell-thank-you','upsell-purchase','thank-you'];
const hashes=JSON.parse(await readFile(path.join(root,'stage-hashes.json'),'utf8'));
for(const stage of Object.keys(hashes)) for(const page of pages) {
  const hash=createHash('sha256').update(await readFile(path.join(root,'previews',stage,page+'.html'))).digest('hex');
  assert.equal(hash,hashes[stage][page],`Stale preview: ${stage}/${page}`);
}
for(const page of pages) for(const view of ['desktop','mobile']) {
  const dir=path.join(root,'comparisons/approved-typography-21');
  const template=JSON.parse(await readFile(path.join(dir,'template',page,view,'comparison.json'),'utf8'));
  assert.equal(template.changedPixels,0,`Template pixels: ${page}/${view}`);
  assert.equal(template.geometry.length,0,`Template geometry: ${page}/${view}`);
  const final=JSON.parse(await readFile(path.join(dir,'final',page,view,'comparison.json'),'utf8'));
  assert.equal(final.failures.length,0,`Failed resources: ${page}/${view}`);
  const referenceOverflow=final.typographyProjection
    ? JSON.parse(await readFile(path.join(dir,'final',page,view,'reference-approved-typography-snapshot.json'),'utf8')).overflow
    : 0;
  assert.equal(final.overflow,referenceOverflow,`New overflow relative to reference: ${page}/${view}`);
  assert.equal(final.settled.stable,true);
  assert.equal(final.settled.fontReady,true);
  assert.equal(final.settled.pendingImages,0);
}
const faq=JSON.parse(await readFile(path.join(root,'comparisons/faq-states-v8-1200/report.json'),'utf8'));
assert.equal(faq.length,10);
for(const state of faq) {
  assert.equal(state.local.answerVisible,true);
  assert.equal(state.reference.answerVisible,true);
  assert.equal(state.local.height,state.reference.height);
  assert.equal(state.local.answerHeight,state.reference.answerHeight);
}
const browser=await chromium.launch({channel:'chrome'});
let linkCount=0;
try {
  const page=await browser.newPage({viewport:{width:1200,height:1000}});
  await page.goto(base+'/review/preview.html',{waitUntil:'load'});
  assert.equal(await page.locator('section[id]').count(),6);
  const links=await page.locator('a[href^="/"]').evaluateAll(nodes=>[...new Set(nodes.map(n=>(n as HTMLAnchorElement).getAttribute('href')!))]);
  for(const href of links) {
    const response=await page.request.get(base+href);
    assert.equal(response.status(),200,href);
    linkCount++;
  }
  await page.screenshot({path:path.join(root,'review/index-desktop.png'),fullPage:true});
} finally {await browser.close();}
const result={status:'passed',templateViews:12,finalViews:12,faqStates:10,verifiedLinks:linkCount,stageHashes:30};
await writeFile(path.join(root,'review/delivery-verification.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
