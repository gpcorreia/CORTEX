import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, copyFile, rm, symlink, realpath } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { startAdsWorkflow, getAdsState, validateAdsInputs, collectAdsFunnelReferences, type AdsDependencies } from "../backend/services/ads.service.js";
import { inspectMetaTemplates, metaRows, writeMetaWorkbook, unzipEntries } from "../backend/services/adsExcel.js";
import { parseAdsStrategy } from "../backend/services/adsStrategy.js";
import type { JobPaths } from "../backend/services/mediaJobs.js";
const source="# 8, 2\nCTA: Learn More\nH: Fresh\nPT:\nFirst paragraph.\n\n#fresh 🌿\nEND_AD";
const inputs={startDate:"2027-01-15",startTime:"00:00",dailyBudget:"100",websiteUrl:"https://example.com/advertorial"};
const templates=["0733","0736"].map(s=>`agents/references/meta-ads/export_20261212_${s}.xlsx`);
async function eventually<T>(check:()=>Promise<T>,predicate:(v:T)=>boolean):Promise<T>{let last:T|undefined;for(let i=0;i<300;i++){const value=await check();last=value;if(predicate(value))return value;await new Promise(r=>setTimeout(r,10));}throw Error("Timeout no teste: "+JSON.stringify(last));}
async function fixture() {
  const root=await mkdtemp(path.join(os.tmpdir(),"ads-test-")),id="e".repeat(24);
  const paths:JobPaths={root,inputsDir:path.join(root,"data/inputs"),stateDir:path.join(root,"data/workflows"),projectsDir:path.join(root,"projects")};
  const project=path.join(paths.projectsDir,"sample-nl-nl");
  for(const p of [paths.inputsDir,paths.stateDir,path.join(root,"data/branding"),path.join(project,"brand"),path.join(project,"ads/copy")])await mkdir(p,{recursive:true});
  for(const file of [...templates,"agents/references/ads-generation.md","agents/references/translation-prompt.md","agents/prompts/03-translation-execution.md","agents/prompts/02-brand-and-media.md"]) {await mkdir(path.dirname(path.join(root,file)),{recursive:true});await copyFile(file,path.join(root,file));}
  await writeFile(path.join(paths.stateDir,id+".json"),JSON.stringify({productId:id,status:"approved",projectPath:project}));
  await writeFile(path.join(paths.inputsDir,id+".json"),JSON.stringify({inputs:{locale:"nl-NL",currency:"EUR"}}));
  await writeFile(path.join(root,"data/branding",id+".json"),JSON.stringify({status:"completed",brandName:"Veloma",master:"brand/master.webp",logo:"brand/logo.webp"}));
  for(const file of ["brand/master.webp","brand/logo.webp","ads/copy/8.jpg","ads/copy/2.webp"])await sharp({create:{width:40,height:50,channels:3,background:"green"}}).webp().toFile(path.join(project,file));
  await writeFile(path.join(project,"ads/creative_strategy.md"),source);
  let translations=0,images=0,failImage=false,failText=false;
  const deps:AdsDependencies={
    task:async()=>{translations++;if(failText)throw Error("Mock invalid API response");return {result:{translations:[{id:"h",text:"Fris"},{id:"pt",text:"Eerste alinea.\n\n#fris 🌿"}],issues:[]},usage:null};},
    image:async(_src,out)=>{images++;if(failImage&&_src.endsWith("8.jpg"))throw Error("Mock image timeout");await sharp({create:{width:80,height:100,channels:3,background:"green"}}).webp().toFile(out);},
  };
  return {root,id,paths,project,deps,counts:()=>({translations,images}),failImage:(value:boolean)=>{failImage=value;},failText:(value:boolean)=>{failText=value;},
    done:()=>eventually(()=>getAdsState(id,paths),s=>Boolean(s&&s.status!=="running")),
    cleanup:()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100})};
}
test("An empty strategy is rejected before either AI lane starts",async()=>{
  const f=await fixture();try{
    await writeFile(path.join(f.project,"ads/creative_strategy.md"),"");
    await assert.rejects(startAdsWorkflow(f.id,inputs,f.paths,f.deps), /Creative Strategy vazio/);
    assert.deepEqual(f.counts(),{translations:0,images:0});
  }finally{await f.cleanup();}
});
test("ad image calls receive only used local funnel references, full-size paths, sheets and the creative brief", async () => {
  const f = await fixture();
  try {
    const translations = path.join(f.root, "data/translations");
    await mkdir(translations);
    await mkdir(path.join(f.project, "funil/preview"), { recursive: true });
    const photo = path.join(f.project, "brand/person.webp");
    await sharp({ create: { width: 120, height: 160, channels: 3, background: "orange" } }).webp().toFile(photo);
    const page = "funil/preview/anything.html";
    await writeFile(path.join(f.project, page), '<section><div style="background-image:url(/api/workflows/example/translation/assets/abc)"><article><div><img src="/api/workflows/example/translation/assets/abc"></div></article></div></section>');
    const translationFile = path.join(translations, f.id + ".json");
    await writeFile(translationFile, JSON.stringify({ pages: [{ output: page }], assets: { abc: "brand/person.webp", def: "brand/master.webp" } }));
    await writeFile(path.join(f.project, "ads/creative-brief.md"), "Use the existing funnel person for the funeral scene.");
    let contexts = 0;
    const image = f.deps.image;
    f.deps.image = async (...args) => {
      const context = JSON.parse(args[2]);
      assert.ok([2, 8].includes(context.creativeNumber));
      assert.equal(context.funnelReferences.images.length, 1);
      assert.equal(context.funnelReferences.images[0].path, await realpath(photo));
      assert.deepEqual(context.funnelReferences.images[0].pages, [page]);
      assert.equal(context.funnelReferences.images[0].hash.length, 64);
      assert.equal(context.funnelReferences.sheets.length, 1);
      assert.equal((await sharp(context.funnelReferences.sheets[0]).metadata()).width, 1200);
      assert.match(context.creativeBrief, /funeral scene/);
      assert.match(context.rules, /preserve the person's facial identity/);
      contexts++;
      return image(...args);
    };
    await startAdsWorkflow(f.id, inputs, f.paths, f.deps);
    const state = await f.done();
    assert.equal(state!.status, "completed", JSON.stringify(state));
    assert.equal(contexts, 2);
    const before = await collectAdsFunnelReferences(f.project, translationFile, path.join(f.root, "sheets"));
    await sharp({ create: { width: 120, height: 160, channels: 3, background: "blue" } }).webp().toFile(photo);
    const after = await collectAdsFunnelReferences(f.project, translationFile, path.join(f.root, "sheets"));
    assert.notEqual(before.images[0].hash, after.images[0].hash);
    assert.notEqual(before.sheets[0], after.sheets[0]);
  } finally { await f.cleanup(); }
});

test("funnel references tolerate missing translation but reject paths or symlinks outside the project", async () => {
  const f = await fixture();
  try {
    const state = path.join(f.root, "translation.json"), work = path.join(f.root, "sheets");
    assert.deepEqual(await collectAdsFunnelReferences(f.project, state, work), { images: [], sheets: [] });
    await writeFile(state, JSON.stringify({ pages: [{ output: "../../outside.html" }] }));
    await assert.rejects(collectAdsFunnelReferences(f.project, state, work));
    await writeFile(path.join(f.root, "outside.html"), "outside");
    await symlink(path.join(f.root, "outside.html"), path.join(f.project, "external.html"));
    await writeFile(state, JSON.stringify({ pages: [{ output: "external.html" }] }));
    await assert.rejects(collectAdsFunnelReferences(f.project, state, work), /fora do projeto/);
  } finally { await f.cleanup(); }
});
test("Blocking translation errors retain their actual explanation",async()=>{
  const f=await fixture();try{
    f.deps.task=async()=>({result:{translations:[],issues:[{id:"h",blocking:true,message:"Produto diferente da referência."}]},usage:null});
    await startAdsWorkflow(f.id,inputs,f.paths,f.deps);const state=await f.done();
    assert.ok(state!.translation.errors.some(e=>e.includes("Produto diferente da referência.")));
    assert.equal(state!.excel.status,"failed");
  }finally{await f.cleanup();}
});
test("Meta template retains all real columns, paused campaign and independent numbered ads without foreign IDs",async()=>{
  const headers=await inspectMetaTemplates(templates);
  assert.equal(headers.length,422);
  const rows=metaRows(headers,parseAdsStrategy(source),validateAdsInputs(inputs),"Veloma",["NL","BE"]);
  const field=(i:number,h:string)=>rows[i][headers.indexOf(h)];
  assert.equal(rows.length,2);assert.equal(field(0,"Ad Name"),"Veloma 2");assert.equal(field(1,"Ad Name"),"Veloma 8");
  assert.equal(field(0,"Campaign Name"),"NL/BE - Veloma");assert.equal(field(0,"Ad Set Name"),"No Targeting - 15/01");
  assert.equal(field(0,"Campaign Daily Budget"),"100.00");assert.equal(field(0,"Campaign Status"),"PAUSED");assert.equal(field(0,"Call to Action"),"LEARN_MORE");
  for(const name of ["Campaign ID","Ad Set ID","Ad ID","Image Hash","Video ID","Link Object ID","Optimized Conversion Tracking Pixels"])assert.equal(field(0,name),"");
  const zip=unzipEntries(writeMetaWorkbook(headers,rows));
  const sheet=zip.get("xl/worksheets/sheet1.xml")!.toString();
  assert.match(sheet,/Eerste|First/);assert.match(sheet,/xml:space="preserve"/);assert.equal((sheet.match(/<row /g)||[]).length,3);
});
test("parallel lanes publish Excel before images; scheduling changes and manual correction reuse AI results",async()=>{
  const f=await fixture();let unblock!:()=>void;const gate=new Promise<void>(r=>{unblock=r;});const image=f.deps.image;
  f.deps.image=async(...args)=>{await gate;return image(...args);};
  try{
    await startAdsWorkflow(f.id,inputs,f.paths,f.deps);
    await assert.rejects(()=>startAdsWorkflow(f.id,inputs,f.paths,f.deps),/execução/);
    const state=await eventually(()=>getAdsState(f.id,f.paths),s=>Boolean(s?.xlsx));
    assert.equal(state!.images.status,"running");assert.equal(state!.status,"running");assert.equal(state!.translation.completed,1);
    unblock();assert.equal((await f.done())!.status,"completed");
    assert.deepEqual(f.counts(),{translations:1,images:2});
    const manual=await sharp({create:{width:80,height:100,channels:3,background:"red"}}).webp().toBuffer();
    await writeFile(path.join(f.project,"ads/generator/8.webp"),manual);
    await startAdsWorkflow(f.id,{...inputs,dailyBudget:"150",startTime:"01:00",websiteUrl:"https://example.com/other"},f.paths,f.deps);await f.done();
    assert.deepEqual(f.counts(),{translations:1,images:2});assert.deepEqual(await readFile(path.join(f.project,"ads/generator/8.webp")),manual);
    await writeFile(path.join(f.project,"ads/copy/2.webp"),manual);
    await startAdsWorkflow(f.id,inputs,f.paths,f.deps);await f.done();assert.deepEqual(f.counts(),{translations:1,images:2});
    await writeFile(path.join(f.project,"ads/creative_strategy.md"),source.replace("Fresh","New heading"));
    await startAdsWorkflow(f.id,inputs,f.paths,f.deps);await f.done();assert.deepEqual(f.counts(),{translations:2,images:2});
  }finally{unblock();await f.done();await f.cleanup();}
});
test("image failure does not block Excel; existing output skips generation on the next run",async()=>{
  const f=await fixture();try{
    f.failImage(true);await startAdsWorkflow(f.id,inputs,f.paths,f.deps);const first=await f.done();assert.equal(first!.status,"partial",JSON.stringify(first));assert.equal(first!.xlsx,true,JSON.stringify(first));assert.equal(first!.images.completed,1);
    f.failImage(false);await startAdsWorkflow(f.id,inputs,f.paths,f.deps);const reused=await f.done();assert.equal(reused!.images.status,"completed");assert.equal(reused!.images.skipped,true);assert.equal(reused!.xlsx,true);assert.deepEqual(f.counts(),{translations:1,images:2});
    await rm(path.join(f.project,"ads/copy/8.jpg"));await startAdsWorkflow(f.id,inputs,f.paths,f.deps);assert.equal((await f.done())!.xlsx,true);
  }finally{await f.cleanup();}
});
test("translation failure preserves images; malformed strategy never calls translation; no originals still exports",async()=>{
  const f=await fixture();try{
    f.failText(true);await startAdsWorkflow(f.id,inputs,f.paths,f.deps);const first=await f.done();assert.equal(first!.translation.status,"failed");assert.equal(first!.images.status,"completed");assert.equal(first!.xlsx,undefined);
    f.failText(false);await startAdsWorkflow(f.id,inputs,f.paths,f.deps);const retry=await f.done();assert.equal(retry!.xlsx,true,JSON.stringify(retry));assert.equal(f.counts().images,2);
    await writeFile(path.join(f.project,"ads/creative_strategy.md"),source.replace("END_AD",""));
    await assert.rejects(startAdsWorkflow(f.id,inputs,f.paths,f.deps), /END_AD/);assert.equal(f.counts().translations,2);
    await writeFile(path.join(f.project,"ads/creative_strategy.md"),source);await rm(path.join(f.project,"ads/copy/8.jpg"));await rm(path.join(f.project,"ads/copy/2.webp"));
    await startAdsWorkflow(f.id,inputs,f.paths,f.deps);const last=await f.done();assert.equal(last!.xlsx,true);assert.equal(last!.images.status,"completed");assert.equal(last!.images.skipped,true);
  }finally{await f.cleanup();}
});
test("headline-only ads translate no empty text and export an empty Body", async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.project, "ads/creative_strategy.md"), "# 2,8\nCTA: Learn More\nH: Fresh\nPT:\n\nEND_AD");
    let calls = 0;
    f.deps.task = async (prompt) => {
      calls++;
      assert.match(prompt, /"id":"h"/);
      assert.doesNotMatch(prompt, /"id":"pt"/);
      return { result: { translations: [{ id: "h", text: "Fris" }], issues: [] }, usage: null };
    };
    await startAdsWorkflow(f.id, inputs, f.paths, f.deps);
    const state = await f.done();
    assert.equal(state!.translation.status, "completed", JSON.stringify(state));
    assert.equal(state!.xlsx, true);
    const translated = parseAdsStrategy(await readFile(path.join(f.project, "ads/creative_strategy_translated.md"), "utf8"));
    assert.equal(translated[0].primaryText, "");
    const headers = await inspectMetaTemplates(templates);
    assert.equal(metaRows(headers, translated, validateAdsInputs(inputs), "Veloma", ["NL"])[0][headers.indexOf("Body")], "");
    await startAdsWorkflow(f.id, { ...inputs, dailyBudget: "150" }, f.paths, f.deps);
    await f.done();
    assert.equal(calls, 1);
  } finally { await f.cleanup(); }
});

test("deterministic campaign input validation",()=>{
  assert.equal(validateAdsInputs(inputs).dailyBudget,"100.00");
  for(const changes of [{startDate:"2027-02-31"},{startTime:"25:00"},{dailyBudget:"0"},{dailyBudget:"1.333"},{websiteUrl:"javascript:alert(1)"},{websiteUrl:"https://u:p@example.com"}])assert.throws(()=>validateAdsInputs({...inputs,...changes}));
});

test("pre-existing generator images bypass image AI, dimensions, originals and missing brand media", async () => {
  const f = await fixture();
  try {
    await mkdir(path.join(f.project, 'ads/generator'));
    const square = await sharp({create:{width:60,height:60,channels:3,background:'red'}}).png().toBuffer();
    const second = await sharp({create:{width:60,height:90,channels:3,background:'blue'}}).jpeg().toBuffer();
    await writeFile(path.join(f.project, 'ads/generator/2.png'), square);
    await writeFile(path.join(f.project, 'ads/generator/8.jpg'), second);
    await rm(path.join(f.project, 'ads/copy'), {recursive:true});
    await rm(path.join(f.project, 'brand/master.webp'));
    await rm(path.join(f.project, 'brand/logo.webp'));
    await startAdsWorkflow(f.id, inputs, f.paths, f.deps);
    const state = await f.done();
    assert.equal(state!.status, 'completed', JSON.stringify(state));
    assert.equal(state!.images.skipped, true);
    assert.equal(state!.images.completed, 2);
    assert.equal(state!.translation.status, 'completed');
    assert.equal(state!.excel.status, 'completed');
    assert.deepEqual(f.counts(), {translations:1,images:0});
    assert.deepEqual(await readFile(path.join(f.project, 'ads/generator/2.png')), square);
    assert.deepEqual(await readFile(path.join(f.project, 'ads/generator/8.jpg')), second);
  } finally { await f.cleanup(); }
});

test("Excel failure retries export only, and missing brand media does not block translation",async()=>{
  const f=await fixture();try {
    await mkdir(path.join(f.project,"ads/meta_ads.xlsx"));
    await startAdsWorkflow(f.id,inputs,f.paths,f.deps);
    const failed=await f.done();assert.equal(failed!.excel.status,"failed");assert.equal(failed!.translation.status,"completed");
    await rm(path.join(f.project,"ads/meta_ads.xlsx"),{recursive:true});
    await startAdsWorkflow(f.id,inputs,f.paths,f.deps);assert.equal((await f.done())!.xlsx,true);assert.deepEqual(f.counts(),{translations:1,images:2});
    await rm(path.join(f.project,"brand/master.webp"));
    await startAdsWorkflow(f.id,inputs,f.paths,f.deps);const missing=await f.done();assert.equal(missing!.images.status,"completed");assert.equal(missing!.images.skipped,true);assert.equal(missing!.xlsx,true);
  }finally{await f.cleanup();}
});

test("invalid AI response blocks export, restart retains explicit recovery status",async()=>{
  const f=await fixture();try {
    f.deps.task=async()=>({result:{translations:[{id:"h",text:"Fris"}],issues:[]},usage:null});
    await startAdsWorkflow(f.id,inputs,f.paths,f.deps);const result=await f.done();assert.equal(result!.translation.status,"failed");assert.equal(result!.xlsx,undefined);
    await writeFile(path.join(f.root,"data/ads",f.id+".json"),JSON.stringify({...result,status:"running",translation:{...result!.translation,status:"running"}}));
    const interrupted=await getAdsState(f.id,f.paths);assert.equal(interrupted!.status,"partial");assert.match(interrupted!.translation.errors.join(" "),/interrompida/);
  }finally{await f.cleanup();}
});

test("an ad image a pixel off 4:5 is fitted to 1080x1350 instead of failing; a square one is not", async () => {
  const { fitFourFive } = await import("../backend/services/ads.service.js");
  const sharpMod = (await import("sharp")).default;
  const { mkdtemp, writeFile: write } = await import("node:fs/promises");
  const os = await import("node:os");
  const pathMod = await import("node:path");
  const dir = await mkdtemp(pathMod.join(os.tmpdir(), "fit45-"));
  const near = pathMod.join(dir, "near.webp"), square = pathMod.join(dir, "square.webp");
  await write(near, await sharpMod({ create: { width: 1122, height: 1402, channels: 3, background: "#fff" } }).webp().toBuffer());
  await write(square, await sharpMod({ create: { width: 1000, height: 1000, channels: 3, background: "#fff" } }).webp().toBuffer());
  assert.equal(await fitFourFive(near), true);
  const m = await sharpMod(near).metadata();
  assert.deepEqual([m.width, m.height], [1080, 1350]);
  assert.equal(await fitFourFive(square), false);
});
