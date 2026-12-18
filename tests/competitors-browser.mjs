import { chromium } from 'playwright';
const browser=await chromium.launch({channel:'chrome'});
try {
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:3110/competitors');await page.locator('#competitors article').first().waitFor();
 const domains=await page.locator('#competitors h3').allTextContents();if(new Set(domains).size!==domains.length)throw new Error('Duplicate competitors');
 const href=await page.getByRole('link',{name:'Meta Ads Library â†—'}).first().getAttribute('href');if(new URL(href).searchParams.get('q')!==`https://${domains[0]}`)throw new Error('Wrong search query');
 await page.getByRole('searchbox').fill('liova');if(await page.locator('#competitors article').count()!==1)throw new Error('Search failed');
 await page.setViewportSize({width:390,height:844});if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw new Error('Mobile overflow');
 await page.getByRole('link',{name:'Product Research',exact:true}).click();await page.getByRole('heading',{name:'Product Research',exact:true}).waitFor();
 await page.getByRole('link',{name:'Competitors',exact:true}).click();await page.getByRole('heading',{name:'Competitors',exact:true}).waitFor();
 if(errors.length)throw new Error(errors.join('\n'));console.log(`${domains.length} unique competitors; links, search, navigation and mobile passed.`);
} finally {await browser.close();}

