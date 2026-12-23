import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { readInputs, validateInputs } from "./inputs.js";
import { getMediaJob, type JobPaths } from "./mediaJobs.js";
import { getBrandState } from "./branding.js";
import { classifyTextBlocks, readPageCaptures } from "./funnelCapture.js";
import { loadTemplates, composePages, type ComposedPage } from "./templateComposition.js";
import { validateCompositionPlan, type CompositionPlan } from "./compositionPlan.js";
import {composeVisualPages} from './visualComposition.js';
import{readVisualAdaptation}from'./visualAdaptationPlan.js';
import{readableOnWhite}from'../tools/contrast.js';

const sha = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** Recover the source guarantee period, including Polish hyphenated headings. */
export function sourceGuaranteeDays(source: string): number | undefined {
  const text=source.replace(/<[^>]*>/g,' ');
  if(!/gwaranc|wypr[oó]b|(?:prze)?testuj|ryzyk|zwrot|garant|garanz|trial|refund|money.back|rembours|geld.?terug/i.test(text))return;
  const days=[...text.matchAll(/\b(\d+)[\s-]*(?:dni(?:ow[ay]\w*)?|giorni|days?|dagen|jours?|dias|tage)\b/gi)].map(m=>Number(m[1]));
  if(new Set(days).size===1)return days[0];
}
const visualCompilations=new Map<string,Promise<ComposedPage[]>>();

/** Match the execution reference's store guarantee without changing other durations. */
export function approvedGuaranteeTranslation(source: string, translated: string, days = 90) {
  if (sourceGuaranteeDays(source) === undefined) return translated;
  return translated.replace(/\b\d+(?=[ -]*(?:dagen|days|jours|dias|tage)\b)/gi, String(days));
}

/**
 * Translation starts only after the deterministic download and Brand & Media
 * stage are complete. The model translates text; the server rebuilds pages.
 */
export async function buildTranslationContext(
  id: string,
  paths: JobPaths,
  competitors?: number[],
) {
  const record = await readInputs(paths.inputsDir, id, paths.projectsDir);
  const inputs = validateInputs(record?.inputs);
  const media = await getMediaJob(id, paths);
  const brand = await getBrandState(id, paths);

  if (!media?.projectPath || media.status !== "approved" || media.inputsChanged)
    throw Error("Conclui o download e a revisão dos ficheiros primeiro.");

  if (inputs.createBrand && brand?.status !== "completed")
    throw Error("Conclui Brand & Media antes de iniciar a tradução.");

  const scope = competitors?.length
    ? [...new Set(competitors)].sort((a, b) => a - b)
    : inputs.competitors.map((_competitor, index) => index + 1);
  if (
    scope.some(
      (competitor) =>
        !Number.isInteger(competitor) ||
        competitor < 1 ||
        competitor > inputs.competitors.length,
    )
  )
    throw Error("Âmbito de concorrentes inválido para tradução.");
  const available=await readPageCaptures(media.projectPath);
  // The visual archive is authoritative. A missing legacy page.json must not
  // make an otherwise complete Download unusable in Section 4.
  for(const entry of [...(media.visualCaptures||[])].reverse()){
    if(entry.page!=='advertorial'&&entry.page!=='content')continue;
    if(available.some(p=>p.competitor===entry.competitor&&p.page===entry.page&&p.capture.visualArchive))continue;
    const archive=path.resolve(media.projectPath,entry.directory);
    const manifest=JSON.parse(await readFile(path.join(archive,'manifest.json'),'utf8'));
    const expected=inputs.competitors[entry.competitor-1]?.[entry.page==='advertorial'?'advertorialUrl':'salesPageUrl'];
    if(!expected||manifest.url.split('#')[0]!==expected.split('#')[0])continue;
    const old=available.find(p=>p.competitor===entry.competitor&&p.page===entry.page);
    if(old)old.capture={...old.capture,visualArchive:archive,requestedUrl:expected};
    else available.push({competitor:entry.competitor,page:entry.page,directory:archive,capture:{url:manifest.url,requestedUrl:expected,title:'',language:'',html:'',css:'',blocks:[],media:[],limitations:[],visualArchive:archive}});
  }
  const captured = available.filter((page) => {
    if (!scope.includes(page.competitor)) return false;
    if (page.competitor > inputs.competitors.length) return false;
    const expected = inputs.competitors[page.competitor - 1][
      page.page === "advertorial" ? "advertorialUrl" : "salesPageUrl"
    ];
    if (!expected) return false;
    return (page.capture.requestedUrl ?? page.capture.url).split("#")[0] ===
      expected.split("#")[0];
  }).map((page) => page.capture.visualArchive?page:({ ...page, capture: classifyTextBlocks(page.capture) }));
  const expectedPages = scope.reduce(
    (total, competitorNumber) => {
      const competitor = inputs.competitors[competitorNumber - 1];
      return total + 1 + Number(Boolean(competitor.advertorialUrl));
    },
    0,
  );
  if (captured.length !== expectedPages)
    throw Error(
      "Falta a estrutura de uma ou mais páginas. Usa Recolher estrutura em falta (sem IA).",
    );

  const templates=await loadTemplates(paths.root);
  const visualAdaptation=await readVisualAdaptation(media.projectPath);if(visualAdaptation&&visualAdaptation.locale!==inputs.locale)throw Error('O plano visual pertence a outro locale.');
  const profileFile=path.join(media.projectPath,"run/product-profile.json");
  let profile:Record<string,string>={};
  try {profile=JSON.parse(await readFile(profileFile,"utf8"));}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
  let heroOffer:{currency?:string;priceCents?:number;compareAtCents?:number}={};
  try{heroOffer=JSON.parse(await readFile(path.join(media.projectPath,"funil/hero-offer.json"),"utf8"));}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
  // The checkout decides (LICOES 28): the hero shows the smallest bundle of the parameters sheet, written as the template writes prices ("€29,95").
  const offerMoney=(value?:number)=>typeof value==="number"&&value>0?new Intl.NumberFormat(inputs.locale,{style:"currency",currency:inputs.currency,minimumFractionDigits:2}).format(value).replace(/(€)\s+/,"$1").replace(/\s+(€)/,"\u00a0$1"):undefined;
  const money=(cents?:number)=>Number.isInteger(cents)&&cents!>0?new Intl.NumberFormat(inputs.locale,{style:"currency",currency:heroOffer.currency||inputs.currency}).format(cents!/100):undefined;
  let logoColour="";if(brand?.logo?.endsWith(".svg")){const svg=await readFile(path.join(media.projectPath,brand.logo),"utf8").catch(()=>"");logoColour=[...svg.matchAll(/(?:fill|stroke)=["'](#[a-fA-F0-9]{6})["']/g)].map(m=>m[1]).find(readableOnWhite)||"";}
  const heroUsps=Array.isArray((profile as any).heroUsps)?(profile as any).heroUsps.filter((value:any):value is string=>typeof value==="string"):undefined;
  const themeValue=(profile as any).theme;const theme=themeValue&&typeof themeValue==='object'?Object.fromEntries(Object.entries(themeValue).filter((entry):entry is [string,string]=>typeof entry[1]==='string'&&/^#[a-f0-9]{3,8}$/i.test(entry[1]))):undefined;
  // The hero GIF (only its pain-to-relief circle moves) is the page's hero; the static WebP is the fallback.
  const generatedHeroes=brand?.selection.filter(s=>s.status==='completed'&&s.generatedSource&&/(?:^|\/)hero[-_.]/i.test(s.generatedSource))??[];
  const generatedHero=generatedHeroes.find(s=>s.animated)||generatedHeroes.find(s=>!s.animated);
  const namedHero=media.assets.find(a=>/(?:^|[-_])(hero|main(?:[-_ ]|%20)?image)(?:[-_.]|$)/i.test(a.sourceUrl));
  const editedHero=namedHero&&brand?.selection.find(s=>s.status==='completed'&&(s.hash===namedHero.hash||s.hash===namedHero.downloadedHash));
  // An automatically matched source image is a fallback, not a manual override
  // of the generated hero selected above (prefer its animated rendition).
  const fallbackHero=generatedHero?'':editedHero?.output||(!inputs.createBrand?namedHero?.optimized||namedHero?.original:undefined)||'';
  const product={theme,productName:profile.productName||brand?.brandName||record.productName||"[Product Name em falta]",storeName:profile.storeName||brand?.brandName||"",storeEmail:(profile as any).storeEmail,storeAddress:(profile as any).storeAddress,currency:inputs.currency,colour:profile.colour||logoColour||"#36573b",master:profile.master||brand?.master||"",logo:brand?.logo||"",heroImage:profile.heroImage||fallbackHero,generatedHeroImage:generatedHero?.output||generatedHero?.generatedSource||"",heroHeading:profile.heroHeading,heroHeadingRichText:profile.heroHeadingRichText,authorImage:profile.authorImage,heroUsps,sidebarUsps:Array.isArray((profile as any).sidebarUsps)?(profile as any).sidebarUsps.filter((v:any)=>typeof v==='string'):undefined,locale:inputs.locale,price:profile.price||offerMoney(inputs.bundles?.[0]?.price)||money(heroOffer.priceCents),compareAtPrice:profile.compareAtPrice||offerMoney(inputs.bundles?.[0]?.compareAtPrice)||money(heroOffer.compareAtCents),offerText:profile.offerText,ctaText:profile.ctaText,heroSubheadline:profile.heroSubheadline,heroReviewHtml:profile.heroReviewHtml,heroReviewName:profile.heroReviewName,heroRating:profile.heroRating,heroReviewCount:profile.heroReviewCount,description:profile.description,bundleText:profile.bundleText,stockPercent:Number.isInteger(Number(profile.stockPercent))&&Number(profile.stockPercent)>0&&Number(profile.stockPercent)<100?Number(profile.stockPercent):undefined,guaranteeDays:Number.isInteger(Number(profile.guaranteeDays))&&Number(profile.guaranteeDays)>0?Number(profile.guaranteeDays):undefined};
  if(!product.guaranteeDays){
    const days=new Set(captured.flatMap(p=>p.capture.blocks.map(b=>sourceGuaranteeDays(b.source)).filter((n):n is number=>n!==undefined)));
    if(days.size===1)product.guaranteeDays=[...days][0];
  }
  const visualComposition=captured.every(p=>Boolean(p.capture.visualArchive))&&['advertorial','content','checkout','upsell-thank-you','upsell-purchase','thank-you'].every(p=>Boolean(templates.visual?.[p as keyof typeof templates.html]));
  const plans:Record<number,CompositionPlan>={};
  for(const competitor of visualComposition?[]:scope){
    try { plans[competitor]=validateCompositionPlan(JSON.parse(await readFile(path.join(media.projectPath,"funil","composition",`competitor-${competitor}.json`),"utf8")),captured.filter(p=>p.competitor===competitor)); }
    catch(e){ if((e as NodeJS.ErrnoException).code!=="ENOENT") throw e; }
  }
  const normalizeAssetUrl=(u:string)=>{try{return decodeURIComponent(u).replace(/^https?:/,'').split('?')[0];}catch{return u;}};
  const assetOverrides:Record<string,string>={};
  const mappedSelection=new Set<string>();
  for(const selection of brand?.selection||[])if(selection.status==='completed'&&selection.output)for(const url of selection.sourceUrls||[]){assetOverrides[normalizeAssetUrl(url)]=selection.output;mappedSelection.add(selection.path);}
  for(const a of media.assets){const selected=brand?.selection.find(s=>s.hash===a.hash||s.hash===a.downloadedHash);if(selected?.status==='completed'&&selected.output)for(const u of [a.sourceUrl,...(a.sources??[]).map(s=>s.url)])assetOverrides[normalizeAssetUrl(u)]=selected.output;}
  for(const source of captured)if(source.capture.visualArchive){const archive=JSON.parse(await readFile(path.join(source.capture.visualArchive,'manifest.json'),'utf8'));for(const resource of archive.resources||[]){const selected=brand?.selection.find(s=>s.status==='completed'&&s.output&&(resource.sha256===s.hash||Boolean(s.sourceHash&&resource.sha256===s.sourceHash)));if(selected?.output){assetOverrides[normalizeAssetUrl(resource.url)]=selected.output;mappedSelection.add(selected.path);}}}
  // Competitor videos were converted to GIF at download (tools/videos.ts): the page shows that GIF.
  const videoGifs:Record<string,string>={};
  // Older downloads kept the source URL on the MP4 record, while the GIF
  // sibling had no provenance. Recover that exact sibling, never by position.
  for(const a of media.assets)if(['mp4','webm'].includes(a.format)){
    const sibling=a.original.replace(/\.(mp4|webm)$/i,'.gif');
    if(existsSync(path.join(media.projectPath,sibling)))for(const url of [a.sourceUrl,...(a.sources||[]).map(s=>s.url)])if(url)videoGifs[normalizeAssetUrl(url).split('#')[0]]=sibling;
  }
  for(const a of media.assets)if(a.format==='gif'){
    const selected=brand?.selection.find(s=>s.hash===a.hash||s.hash===a.downloadedHash);
    const original=existsSync(path.join(media.projectPath,a.original))?a.original:selected?.source;
    if(original&&existsSync(path.join(media.projectPath,original)))
      for(const u of [a.sourceUrl,...(a.sources??[]).map(s=>s.url)])if(u)videoGifs[normalizeAssetUrl(u).split('#')[0]]=original;
  }
  let pages:ComposedPage[];
  const pageMapVersion = await readFile(path.join(media.projectPath, "funil/page-map.json"), "utf8").catch(() => "");
  templates.fingerprint += ":page-map:" + sha(pageMapVersion);
  if(visualComposition){const cacheKey=sha(JSON.stringify({id,project:media.projectPath,sources:captured,scope,adaptation:visualAdaptation,templates:templates.fingerprint,product,sourceBrand:profile.sourceBrand,assetOverrides,videoGifs}));let compilation=visualCompilations.get(cacheKey);if(!compilation){compilation=composeVisualPages(captured,scope,templates,{...product,sourceBrand:profile.sourceBrand,assetOverrides,videoGifs},id,media.projectPath,{adaptation:visualAdaptation});visualCompilations.set(cacheKey,compilation);void compilation.catch(()=>visualCompilations.delete(cacheKey));if(visualCompilations.size>4)visualCompilations.delete(visualCompilations.keys().next().value!);}pages=await compilation;}
  else pages=composePages(captured,scope,templates,product,id,plans);
  const translationInstructions = await Promise.all([
    readFile(
      path.join(paths.root, "agents/references/translation-prompt.md"),
      "utf8",
    ),
    readFile(
      path.join(paths.root, "agents/prompts/03-translation-execution.md"),
      "utf8",
    ),
  ]);
  const fingerprint = sha(
    JSON.stringify({
      locale: inputs.locale,
      currency: inputs.currency,
      brandName: brand?.brandName ?? "",
      instructions: translationInstructions.map(sha),
      templates:templates.fingerprint,
      product,
      sourceMetadata:captured.map(p=>({competitor:p.competitor,page:p.page,title:p.capture.title})),
      pages: pages.map((page) => [
        page.competitor,
        page.page,
        page.capture,
      ]),
    }),
  );

  return {
    inputs,
    media,
    brand,
    captured,
    pages,
    fingerprint,
    project: media.projectPath,
    brandingReady: true,
    visualComposition,
    visualAdaptation,
    compositionProduct:{...product,sourceBrand:profile.sourceBrand,assetOverrides},
    unmappedBrandMedia:(brand?.selection||[]).filter(s=>s.status==='completed'&&s.output&&!mappedSelection.has(s.path)&&!media.assets.some(a=>s.hash===a.hash||s.hash===a.downloadedHash)).map(s=>({path:s.path,output:s.output,reason:'Sem correspondência exata de proveniência no Download atual; resultado preservado e não aplicado por aproximação.'})),
  };
}

