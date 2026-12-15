import express from'express';import{readFile}from'node:fs/promises';import path from'node:path';
const root=path.resolve('tmp/section4-visual-integration'),app=express();
app.use((_req,res,next)=>{res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; form-action 'none'; base-uri 'none'");next();});
app.get('/api/workflows/:id/translation/assets/:key',async(req,res)=>{try{const registry=JSON.parse(await readFile(path.join(root,'preview-assets.json'),'utf8')),relative=registry.assets[req.params.key];if(!relative)throw Error();const full=path.resolve(registry.project,relative);if(!full.startsWith(path.resolve(registry.project)+path.sep))throw Error();res.sendFile(full);}catch{res.status(404).end();}});
app.get('/api/workflows/:id/translation/preview/:competitor/:page',async(req,res)=>{if(!['advertorial','content','checkout','upsell-thank-you','upsell-purchase','thank-you'].includes(req.params.page)){res.status(404).end();return;}res.type('html').send(await readFile(path.join(root,'previews/final',req.params.page+'.html'),'utf8'));});
app.use((req,res,next)=>{if(req.path.endsWith('.html')&&!req.path.endsWith('/preview.html')&&!/^\/previews\/[a-z-]+\/[a-z-]+\.html$/.test(req.path)){res.status(404).end();return;}next();});
app.use(express.static(root,{index:false}));
app.get('/',(_req,res)=>{res.type('html').send('<h1>Secção 4 — revisão isolada</h1>'+['advertorial','content','checkout','upsell-thank-you','upsell-purchase','thank-you'].map(p=>`<p><a href="/previews/final/${p}.html">${p}</a></p>`).join(''));});
app.listen(1006,'127.0.0.1',()=>console.log('Section 4 review http://127.0.0.1:1006/'));
