import{test}from'node:test';
import assert from'node:assert/strict';
import{mkdtemp,writeFile,readFile,rm}from'node:fs/promises';
import path from'node:path';
import os from'node:os';
import{normalizeTrademarkLogo}from'../backend/tools/logo.js';
import{chromium}from'playwright';

test('textLength wordmarks and their trademark fit inside the canvas after repeated normalization',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'logo-text-length-'));
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const file=path.join(dir,'logo.svg');
  // The old normalizer measured the natural text width, then cropped the
  // stretched last letter. Begin already clipped to also exercise recovery.
  await writeFile(file,'<svg xmlns="http://www.w3.org/2000/svg" width="274" height="70" viewBox="4.25 4.25 222.5 54.5"><text x="48" y="55" font-family="Arial" font-size="56" font-weight="700" textLength="200" lengthAdjust="spacingAndGlyphs">Liftiva</text><text x="210" y="24" font-family="Arial" font-size="16">™</text></svg>');
  const page=await browser.newPage();
  for(let pass=0;pass<2;pass++){
   await normalizeTrademarkLogo(file);
   await page.setContent(await readFile(file,'utf8'));
   const measured=await page.evaluate(()=>{
    const root=document.querySelector('svg')!;
    const [word,mark]=root.querySelectorAll('text');
    const wordBox=word.getBBox(),markBox=mark.getBBox(),all=root.getBBox(),view=root.viewBox.baseVal;
    return {wordRight:wordBox.x+wordBox.width,markLeft:markBox.x,
     fits:all.x>view.x&&all.y>view.y&&all.x+all.width<view.x+view.width&&all.y+all.height<view.y+view.height};
   });
   assert.ok(measured.wordRight>240,'the stretched word must retain its full width');
   assert.ok(Math.abs(measured.markLeft-measured.wordRight)<3,'trademark follows the final visible letter');
   assert.ok(measured.fits,'all artwork must fit strictly inside the viewBox');
  }
 }finally{await browser.close();await rm(dir,{recursive:true,force:true});}
});

test('a superscript trademark inside the wordmark is accepted and remains attached',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'logo-tspan-'));
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const file=path.join(dir,'logo.svg');
  await writeFile(file,'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 270 65"><g fill="#102b40"><text x="40" y="51" font-family="Arial,sans-serif" font-size="48" font-weight="700">Rollora<tspan font-size="13" dx="1" dy="-29">&#8482;</tspan></text></g></svg>');
  for(let i=0;i<2;i++)await normalizeTrademarkLogo(file);
  const page=await browser.newPage();await page.setContent(await readFile(file,'utf8'));
  const measured=await page.evaluate(()=>{
   const [word,mark]=document.querySelectorAll('text');const w=word.getBBox(),m=mark.getBBox();
   return{word:word.textContent,mark:mark.textContent,gap:m.x-w.x-w.width,above:m.y+m.height<w.y+w.height*.6,color:getComputedStyle(mark).fill,size:getComputedStyle(mark).fontSize};
  });
  assert.equal(measured.word,'Rollora');assert.equal(measured.mark,'™');assert.ok(Math.abs(measured.gap)<3);assert.ok(measured.above);assert.equal(measured.size,'13px');assert.equal(measured.color,'rgb(16, 43, 64)');
 }finally{await browser.close();await rm(dir,{recursive:true,force:true});}
});

test('outlined artwork beyond the old viewBox is recovered without clipping',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'logo-outside-canvas-'));
 try{
  const file=path.join(dir,'logo.svg');
  await writeFile(file,'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40" aria-label="Signalora™"><path d="M4 10h150v20H4z"/><path d="M156 4h8v6h-8z"/></svg>');
  await normalizeTrademarkLogo(file);
  const output=await readFile(file,'utf8');
  const [,x,,width]=output.match(/viewBox="([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+)"/)!;
  assert.ok(Number(x)+Number(width)>164,'canvas includes paths outside its original viewport');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('outlined logos accept the same trademark as a literal, decimal or hexadecimal entity',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'logo-trademark-'));
 try{
  for(const [index,mark]of ['™','&#8482;','&#x2122;','&#x02122;'].entries()){
   const file=path.join(dir,`${index}.svg`);
   const drawing='<path d="M4 10h70v20H4z"/><path d="M76 4h8v6h-8z"/>';
   await writeFile(file,`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40" aria-label="Signalora${mark}">${drawing}</svg>`);
   await normalizeTrademarkLogo(file);
   const output=await readFile(file,'utf8');
   assert.ok(output.includes(drawing),'normalization must preserve the outlined artwork');
   assert.ok(output.includes(`aria-label="Signalora${mark}"`));
   assert.doesNotMatch(output,/viewBox="0 0 100 40"/);
  }
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('an outlined wordmark without a declared trademark is still rejected',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'logo-no-trademark-'));
 try{
  const file=path.join(dir,'logo.svg');
  await writeFile(file,'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40" aria-label="Signalora"><path d="M4 10h70v20H4z"/></svg>');
  await assert.rejects(()=>normalizeTrademarkLogo(file),/viewBox/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('an outlined logo accepts a trademark in a title referenced by aria-labelledby', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'logo-labelledby-'));
  try {
    const file = path.join(dir, 'logo.svg');
    const contents = '<title id="wordmark-title">Archive™</title><path d="M4 10h70v20H4z"/><path d="M76 4h8v6h-8z"/>';
    await writeFile(file, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40" aria-labelledby="wordmark-title">${contents}</svg>`);
    await normalizeTrademarkLogo(file);
    const output = await readFile(file, 'utf8');
    assert.ok(output.includes(contents));
    assert.doesNotMatch(output, /viewBox="0 0 100 40"/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
