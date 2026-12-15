import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { chromium } from "playwright";
import { mkdtemp,mkdir,readFile,writeFile,copyFile,rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { workspaceRoot } from "../backend/config.js";
import { createTranslationController } from "../backend/controllers/translation.controller.js";
import { workflowView } from "../backend/services/workflowMonitor.js";
import { getTranslationState, approveTranslation, readApprovedTranslation } from "../backend/services/siteTranslation.js";
import { isAiWorkQueued } from "../backend/services/branding.js";
import { readPageCaptures,savePageCapture } from "../backend/services/funnelCapture.js";
import { fixedTemplate,loadTemplates } from "../backend/services/templateComposition.js";
import type { JobPaths } from "../backend/services/mediaJobs.js";

test("normal Section 4 button composes a captured product, serves six final pages and links advertorial to its own Sales Page",async()=>{
  const originalId="d5b880378a1a6aec0ac24942",id=randomBytes(12).toString("hex");
  const media=JSON.parse(await readFile(path.join(workspaceRoot,"data/workflows",originalId+".json"),"utf8"));
  const originalProject=media.projectPath as string;
  const captures=await readPageCaptures(originalProject);assert.ok(captures.length>=2,"captured product required");
  const temporary=await mkdtemp(path.join(os.tmpdir(),"six-pages-"));
  const paths:JobPaths={root:workspaceRoot,inputsDir:path.join(temporary,"inputs"),stateDir:path.join(temporary,"workflows"),projectsDir:path.join(temporary,"projects")};
  const project=path.join(paths.projectsDir,"captured-product");
  for(const directory of [project,paths.inputsDir,paths.stateDir,path.join(temporary,"branding"),path.join(project,"run")])await mkdir(directory,{recursive:true});
  const brand=JSON.parse(await readFile(path.join(workspaceRoot,"data/branding",originalId+".json"),"utf8"));
  await writeFile(path.join(paths.stateDir,id+".json"),JSON.stringify({...media,productId:id,projectPath:project}));
  await copyFile(path.join(workspaceRoot,"data/inputs",originalId+".json"),path.join(paths.inputsDir,id+".json"));
  await writeFile(path.join(temporary,"branding",id+".json"),JSON.stringify({...brand,productId:id}));
  for(const p of captures)await savePageCapture(project,p.competitor,p.page,p.capture);
  const files=new Set<string>([brand.master,brand.logo,...brand.selection.map((s:{output?:string})=>s.output),...media.assets.flatMap((a:{original?:string;optimized?:string})=>[a.original,a.optimized])].filter(Boolean));
  for(const file of files){if(path.isAbsolute(file)||file.includes(".."))continue;await mkdir(path.dirname(path.join(project,file)),{recursive:true});await copyFile(path.join(originalProject,file),path.join(project,file)).catch(()=>{});}
  await writeFile(path.join(project,"run/product-profile.json"),JSON.stringify({productName:brand.brandName,storeName:"TestStore",price:"€29,95",compareAtPrice:"€60,00"}));
  let calls=0;
  const controller=createTranslationController(paths,async prompt=>{
    if(prompt.includes("structural planner for a website reconstruction")){
      const input=JSON.parse(prompt.split("Captured data:\n")[1]) as {page:"advertorial"|"content";order:string[]}[];
      return {result:{version:1,pages:Object.fromEntries(input.map(item=>[item.page,{sections:[item.order]}]))},usage:null};
    }
    calls++;const blocks=JSON.parse(prompt.split("Blocks: ").at(-1)!) as {id:string;source:string}[];
    return {result:{translations:blocks.map(b=>({id:b.id,text:b.source})),issues:[]},usage:null};
  });
  const app=express();app.use(express.json());
  app.get("/workflows/:id",(_req,res)=>{res.sendFile(path.join(workspaceRoot,"backend/public/workflows.html"));});
  app.get("/api/workflows/:id",async(_req,res)=>{res.json(await workflowView(id,paths));});
  app.post("/api/workflows/:id/translation/start",controller.start);
  app.get("/api/workflows/:id/translation/preview/:competitor/:page",controller.preview);
  app.get("/api/workflows/:id/translation/assets/:asset",controller.asset);
  app.get("/js/cortex-shell.js",(_req,res)=>{res.type("js").send("");});
  app.use(express.static(path.join(workspaceRoot,"backend/public")));
  const server=app.listen(0,"127.0.0.1");await new Promise<void>(r=>server.once("listening",r));
  const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    await page.route("https://**",route=>route.abort());
    await page.goto(`${base}/workflows/${id}`);
    await page.locator('[data-step="4"]').click();
    await page.locator('[data-action="translate-site"]').click();
    try {await page.getByRole("link",{name:"Thank You Page · Concorrente 1",exact:true}).waitFor({timeout:15000});}
    catch(e){const state=await getTranslationState(id,paths),view=await workflowView(id,paths);throw Error(JSON.stringify({status:state?.status,message:state?.message,blocks:state?.translatedBlocks,total:state?.uniqueBlocks,pages:state?.pages.map(p=>p.page),stale:view?.translation.stale,error:view?.translation.inputError,notice:await page.locator("#notice").innerText(),links:await page.locator('a[href*="translation/preview"]').allTextContents(),calls})+String(e));}
    const state=await getTranslationState(id,paths);assert.equal(state!.pages.length,6);assert.ok(calls>0);
    const templates=await loadTemplates(workspaceRoot);
    for(const entry of state!.pages){
      const response=await page.request.get(`${base}/api/workflows/${id}/translation/preview/${entry.competitor}/${entry.page}`);
      assert.equal(response.status(),200,entry.page);const html=await response.text();
      if(!["advertorial","content"].includes(entry.page))assert.equal(html,fixedTemplate(templates.html[entry.page],entry.page,{productName:brand.brandName,storeName:"TestStore",colour:"",master:"",logo:""}));
      const preview=await browser.newPage();await preview.route("https://**",route=>route.abort());await preview.goto(response.url(),{waitUntil:"domcontentloaded"});
      assert.ok(await preview.locator("body").count());
      if(entry.page==="advertorial"){
        const cta=preview.locator('a[href$="/preview/1/content"]:visible').first();await cta.click();await preview.waitForURL(/\/preview\/1\/content$/);
        await preview.screenshot({path:path.join(workspaceRoot,"tmp/section4-sales-desktop.png"),fullPage:false});
        await preview.setViewportSize({width:390,height:844});await preview.screenshot({path:path.join(workspaceRoot,"tmp/section4-sales-mobile.png"),fullPage:false});
      }
      await preview.close();
    }
    await approveTranslation(id,paths);
    const approved=await readApprovedTranslation(id,paths);
    assert.equal(approved.pages.length,6);
    assert.equal(approved.fingerprint,(await getTranslationState(id,paths))!.fingerprint);
    assert.ok(await readFile(path.join(project,"funil","approved-version.json")));
  }finally{
    await browser.close();await new Promise<void>(r=>server.close(()=>r()));
    for(let i=0;i<1000&&isAiWorkQueued("translation:"+id);i++)await new Promise(r=>setTimeout(r,10));
    await rm(temporary,{recursive:true,force:true,maxRetries:4,retryDelay:100});
    await rm(path.join(workspaceRoot,"tmp/product-media-jobs",id),{recursive:true,force:true,maxRetries:4,retryDelay:100});
  }
});
