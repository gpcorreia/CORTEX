import{chromium}from'playwright';
import{mkdir,readFile,writeFile}from'node:fs/promises';
import path from'node:path';
import{settlePage,inspectVisual,compareImages,progressiveScroll}from'../backend/services/originalCapture.js';
import{editorialTypographyCss,editorialTypographyPolicy,localPoppinsFontCss}from'../backend/services/editorialTypography.js';
const base=path.resolve('tmp/section4-visual-integration'),root=path.join(base,'comparisons/faq-states-v8-1200'),b=await chromium.launch({channel:'chrome'}),report:any[]=[];
const selectors=JSON.parse(await readFile(path.join(base,'typography-reference-selectors.json'),'utf8'));
try{
 for(const view of['desktop','mobile']){
  const c=await b.newContext({viewport:{width:view==='desktop'?1200:390,height:view==='desktop'?1000:844},deviceScaleFactor:1,locale:'en-US',colorScheme:'light'});
  await c.route('**/*',r=>!['GET','HEAD'].includes(r.request().method())||/connect.facebook.net|google-analytics|googletagmanager/.test(r.request().url())?r.abort():r.continue());
  const pages={reference:await c.newPage(),local:await c.newPage()};
  await pages.reference.goto('https://www.louvidian.com/liviara/product');
  await pages.local.goto('http://127.0.0.1:1006/previews/final/content.html');
  for(const p of Object.values(pages)){await progressiveScroll(p);await settlePage(p);await p.addStyleTag({content:'*,*::before,*::after{transition:none!important;animation:none!important}'});}
  const marked=await pages.reference.evaluate((entries:{selector:string;type:string}[])=>{let count=0;for(const entry of entries){const elements=[...document.querySelectorAll(entry.selector)];if(!elements.length)throw Error('Reference component changed: '+entry.selector);for(const element of elements){element.setAttribute('data-editorial-type',entry.type);count++;}}return count;},selectors.content[view]);
  await pages.reference.addStyleTag({content:(await localPoppinsFontCss())+editorialTypographyCss});
  await settlePage(pages.reference);
  for(let i=0;i<5;i++){
   const dir=path.join(root,view,'faq-'+(i+1));await mkdir(dir,{recursive:true});const metrics:any={};
   for(const[type,p]of Object.entries(pages)){
    const controls=type==='local'?p.locator(`[data-visual-layout="${view}"] summary`):p.locator('.faq-header');
    await controls.nth(i).click();await progressiveScroll(p);await settlePage(p,2500);await p.evaluate(()=>scrollTo(0,0));
    await p.screenshot({path:path.join(dir,type+'.png'),fullPage:true,animations:'disabled'});
    const snapshot=await inspectVisual(p);await writeFile(path.join(dir,type+'-snapshot.json'),JSON.stringify(snapshot));
    metrics[type]={height:snapshot.height,trigger:await controls.nth(i).textContent(),answerHeight:await controls.nth(i).evaluate(e=>e.nextElementSibling!.getBoundingClientRect().height),answerVisible:await controls.nth(i).evaluate(e=>getComputedStyle(e.nextElementSibling!.querySelector('.faq-content')!).visibility==='visible')};
   }
   const diff=await compareImages(path.join(dir,'reference.png'),path.join(dir,'local.png'),dir);
   const row={view,index:i+1,typographyProjection:editorialTypographyPolicy,projectedFields:marked,...metrics,changedPixels:diff.changedPixels,ratio:diff.ratio};report.push(row);
   await writeFile(path.join(root,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(row));
  }
  await c.close();
 }
}finally{await b.close();await mkdir(root,{recursive:true});await writeFile(path.join(root,'report.json'),JSON.stringify(report,null,2));}
