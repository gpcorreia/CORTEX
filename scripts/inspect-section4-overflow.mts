import{chromium}from'playwright';
const browser=await chromium.launch({channel:'chrome'});const page=await browser.newPage({viewport:{width:390,height:844}});
await page.goto('http://127.0.0.1:1006/previews/final/advertorial.html');await page.evaluate(()=>document.fonts.ready);
console.log(JSON.stringify(await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,nodes:[...document.querySelectorAll('body img')].filter(e=>e.getBoundingClientRect().x<0).map(e=>({html:e.outerHTML,ancestors:[e.parentElement,e.parentElement?.parentElement,e.parentElement?.parentElement?.parentElement].map(p=>p?{tag:p.tagName,id:p.id,class:p.className,component:p.getAttribute('data-template-component'),width:getComputedStyle(p).width}:null)}))})),null,2));await browser.close();
