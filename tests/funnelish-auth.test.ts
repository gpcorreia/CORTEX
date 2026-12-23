import{test}from'node:test';import assert from'node:assert/strict';import{chromium}from'playwright';
import{isLoggedIn}from'../backend/services/funnelishBrowser.js';
import{dismissFunnelishWelcome}from'../backend/services/funnelishFunnel.js';

test('known Funnelish welcome overlay is dismissed without touching other dialogs',async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage();
  await page.setContent('<div class="welcome-popup"><h2>Funnelish V3 is here</h2><button aria-label="Close" onclick="this.parentElement.remove()">×</button></div><div role="dialog"><button aria-label="Close">Other dialog</button></div>');
  await page.evaluate("document.querySelector('.welcome-popup').style.display='none'; setTimeout(()=>document.querySelector('.welcome-popup').style.display='block',150)");
  await dismissFunnelishWelcome(page);
  assert.equal(await page.locator('.welcome-popup').count(),0);
  assert.equal(await page.locator('[role=dialog]').count(),1);
  await dismissFunnelishWelcome(page);
 }finally{await browser.close();}
});

test('Funnelish auth waits for delayed login form and never treats blank/loading as authenticated',async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage();assert.equal(await isLoggedIn(page),false);
  await page.route('https://app.funnelish.com/**',r=>r.fulfill({contentType:'text/html',body:'<html><body><p>Loading</p><script>setTimeout(()=>{document.body.innerHTML=\'<input type="password">\';history.replaceState(null,"","/login")},150)</script></body></html>'}));
  await page.goto('https://app.funnelish.com/funnels');assert.equal(await isLoggedIn(page),false);
 }finally{await browser.close();}
});

test('Funnelish auth requires a visible authenticated navigation, including empty funnel lists',async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage();
  await page.route('https://app.funnelish.com/**',r=>r.fulfill({contentType:'text/html',body:'<html><body><script>setTimeout(()=>{document.body.innerHTML=\'<nav><a href="/funnels">Funnels</a></nav>\'},150)</script></body></html>'}));
  await page.goto('https://app.funnelish.com/funnels');assert.equal(await isLoggedIn(page),true);
  await page.setContent('<input type="password"><a href="/funnels">Funnels</a>');assert.equal(await isLoggedIn(page),false);
 }finally{await browser.close();}
});
