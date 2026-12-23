import express from 'express';import {readFile}from'node:fs/promises';import path from'node:path';import {chromium}from'playwright';
const project=path.resolve('projects/teeth-paste-nl-nl'),s=JSON.parse(await readFile('data/translations/850959881a205b64e7a094a2.json','utf8')),app=express();
app.get('/preview',async(_q,r)=>r.type('html').send(await readFile(project+'/funil/preview/competitor-1/content.html','utf8')));
app.get('/api/workflows/:id/translation/assets/:key',(q,r)=>s.assets[q.params.key]?r.sendFile(path.join(project,s.assets[q.params.key])):r.sendStatus(404));app.use(express.static(path.resolve('backend/public')));
const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));const b=await chromium.launch({channel:'chrome'});
try{const p=await b.newPage({viewport:{width:390,height:900}});await p.goto('http://127.0.0.1:'+(server.address()as any).port+'/preview');
await p.evaluate('globalThis.__name=(f)=>f');
console.log(JSON.stringify(await p.evaluate(()=>[...document.querySelectorAll('[data-visual-layout="mobile"] .btn-headline')].map(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {text:e.textContent,style:e.getAttribute('style'),node:e.getAttribute('data-visual-node'),color:s.color,display:s.display,visibility:s.visibility,opacity:s.opacity,rect:{x:r.x,y:r.y,w:r.width,h:r.height},parents:[e.parentElement,e.parentElement?.parentElement].map(x=>x&&({cls:x.className,display:getComputedStyle(x).display,visibility:getComputedStyle(x).visibility}))}})),null,2));
}finally{await b.close();server.close();}
