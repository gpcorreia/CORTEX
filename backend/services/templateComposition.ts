import { parseHTML } from "linkedom";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import type { CapturedPage, PageCapture, TextBlock } from "./funnelCapture.js";
import { applyBlock } from "./funnelPreview.js";
import {applyInlineFontAliases} from './fontIsolation.js';
import type { CompositionPlan } from "./compositionPlan.js";

export const finalPages = ["advertorial","content","checkout","upsell-thank-you","upsell-purchase","thank-you"] as const;
export type FinalPage = typeof finalPages[number];
export const templateName = (page:FinalPage)=>page==="content"?"sales-page":page;
export interface ComposedPage {competitor:number;page:FinalPage;directory:string;capture:PageCapture;fixed:boolean}
export interface CompositionProduct {productName:string;storeName:string;storeEmail?:string;storeAddress?:string;currency?:string;colour:string;theme?:Record<string,string>;master:string;logo:string;heroImage?:string;generatedHeroImage?:string;heroHeading?:string;heroHeadingRichText?:string;authorImage?:string;heroUsps?:string[];sidebarUsps?:string[];price?:string;compareAtPrice?:string;offerText?:string;ctaText?:string;heroSubheadline?:string;heroReviewHtml?:string;heroReviewName?:string;heroRating?:string;heroReviewCount?:string;locale?:string;description?:string;sourceBrand?:string;bundleText?:string;guaranteeDays?:number;stockPercent?:number;assetOverrides?:Record<string,string>;/** Competitor video URL (no query/fragment) → its GIF converted at download (content/copy/…gif). */videoGifs?:Record<string,string>}
export interface TemplateSet {html:Record<FinalPage,string>;fingerprint:string;visual?:Partial<Record<FinalPage,{archive:string;components?:Record<string,any>}>>}
export async function loadTemplates(root:string):Promise<TemplateSet> {
  const html={} as Record<FinalPage,string>;
  // The checked-in library lives inside the extracted audit package. Keep the
  // legacy path as a compatibility fallback for older workspaces.
  // The audited library (with visual-reference archives and component catalogue)
  // must win. The old flat copy lacks visual archives and silently forces the
  // legacy composer if it is restored next to it (e.g. by a git checkout/deploy).
  const roots=[
    path.join(root,"funnelish-library","auditoria-templates-louvidian","Templates"),
    path.join(root,"funnelish-library","Templates"),
  ];
  let templateRoot="";
  for(const candidate of roots){
    try { await readFile(path.join(candidate,"manifest.json")); templateRoot=candidate; break; }
    catch(e){ if((e as NodeJS.ErrnoException).code!=="ENOENT") throw e; }
  }
  if(!templateRoot) throw Error("Biblioteca de templates Louvidian em falta.");
  for(const page of finalPages){
    const dir=path.join(templateRoot,templateName(page));
    // Louvidian's fixed pages render their offer/review blocks in a browser
    // bootstrap script. The preview is intentionally sandboxed (no scripts),
    // so use the checked-in, script-free DOM snapshot for those pages. The
    // original reference.html remains untouched beside it for provenance.
    const hydrated=path.join(dir,"hydrated.html");
    try { html[page]=await readFile(hydrated,"utf8"); }
    catch(e) { if((e as NodeJS.ErrnoException).code!=="ENOENT") throw e; html[page]=await readFile(path.join(dir,"reference.html"),"utf8"); }
  }
  const visual:TemplateSet['visual']={};
  let components:Record<string,any>={};try{components=JSON.parse(await readFile(path.join(templateRoot,'visual-components.json'),'utf8'));}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  try{const catalogue=JSON.parse(await readFile(path.join(templateRoot,'visual-adaptation-components.json'),'utf8'));for(const page of ['advertorial','content']as const){components[page]||={};components[page].adaptationCatalogue={};for(const[key,definition]of Object.entries(catalogue[page]||{})as [string,any][]){const markup:Record<string,string>={};for(const[view,file]of Object.entries(definition.files)as [string,string][])markup[view]=await readFile(path.join(templateRoot,templateName(page),file),'utf8');components[page].adaptationCatalogue[key]={...definition,markup};}}}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  for(const page of finalPages)for(const [filesKey,markupKey]of [['authorFiles','authorMarkup'],['heroTrustFiles','heroTrustMarkup'],['sidebarStyleFiles','sidebarStyles'],['navbarStyleFiles','navbarStyles']])if(components[page]?.[filesKey]){components[page][markupKey]={};for(const [view,file]of Object.entries(components[page][filesKey]))components[page][markupKey][view]=await readFile(path.join(templateRoot,templateName(page),file as string),'utf8');}
  for(const page of finalPages)try{const pointer=JSON.parse(await readFile(path.join(templateRoot,templateName(page),'visual-reference.json'),'utf8'));visual[page]={archive:path.resolve(templateRoot,templateName(page),pointer.directory),components:components[page]};}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  let rules="";
  try { rules=await readFile(path.join(root,"funnelish-library/ADVERTORIAL_RULES.md"),"utf8"); }
  catch(e) { if((e as NodeJS.ErrnoException).code!=="ENOENT") throw e; }
  const implementation=(await Promise.all(['templateComposition.ts','visualComposition.ts','funnelPreview.ts','visualAdaptationPlan.ts','fontIsolation.ts','editorialTypography.ts'].map(name=>readFile(new URL('./'+name,import.meta.url),'utf8')))).join('\n');
  return {html,visual,fingerprint:createHash("sha256").update(JSON.stringify(html)+JSON.stringify(visual)+rules+implementation).digest("hex")};
}
const text=(value:string)=>value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const names=(html:string,p:CompositionProduct)=>html.replace(/product[ _]?name/gi,()=>text(p.productName)).replace(/store[ _]?name/gi,()=>text(p.storeName||"[Store Name em falta]"));

/** Fixed pages are literal copies, including whitespace, except authorized names. */
export function fixedTemplate(html:string,page:FinalPage,p:CompositionProduct) {
  if(page!=="checkout")return names(html,p);
  // The actual Library checkout footer is the last section (el-263588).
  const marker=html.indexOf('section el-263588');
  if(marker<0)throw Error("Checkout · footer: componente el-263588 em falta no template.");
  const start=html.lastIndexOf("<div",marker), scriptEnd=html.indexOf("<script",marker);
  const end=scriptEnd<0?html.length:scriptEnd;
  if(start<0)throw Error("Checkout · footer: limites do template inválidos.");
  return html.slice(0,start)+names(html.slice(start,end),p)+html.slice(end);
}
function safeInline(html:string) {
  const d=parseHTML(`<html><body><div id="copy">${html}</div></body></html>`).document, root=d.querySelector("#copy")!;
  root.querySelectorAll("script,style,iframe,object,form,input,button").forEach(e=>e.remove());
  for(const el of [...root.querySelectorAll("*")]) {
    if(!["STRONG","B","EM","I","U","BR","SPAN","A","UL","OL","LI","P","BLOCKQUOTE","SUP","SUB"].includes(el.tagName)){el.replaceWith(...el.childNodes);continue;}
    const href=el.getAttribute("data-source-href")||el.getAttribute("href");
    for(const a of [...el.attributes])el.removeAttribute(a.name);
    if(el.tagName==="A"&&href&&/^(https?:\/\/|#|\/)/i.test(href))el.setAttribute("href",href);
  }
  return root.innerHTML;
}
interface Editorial {tag:string;html:string;sourceId?:string;sourceIds?:string[];media?:string}
/** Extract semantic data in DOM order; no competitor classes/styles reach output. */
function extract(capture:PageCapture):Editorial[] {
  const d=parseHTML(`<html>${capture.html}</html>`).document;
  d.querySelectorAll("nav,footer,aside,script,style,[role=navigation],[role=contentinfo],.comments,[data-comments],.navbar,.footer").forEach(e=>e.remove());
  const blocks=new Map(capture.blocks.map(b=>[b.id,b]));const result:Editorial[]=[];
  const emittedAuthors=new Set<string>();
  const emittedPlain=new Set<string>();
  const emittedMediaUrls=new Set<string>();
  const visit=(el:Element)=>{
    if(el.matches("ul,ol")){const copy=el.cloneNode(true) as Element;const sourceIds=[...el.querySelectorAll("[data-funnel-block]")].map(node=>node.getAttribute("data-funnel-block")!).filter(Boolean);for(const node of [...copy.querySelectorAll("[data-funnel-block]")]){const original=blocks.get(node.getAttribute("data-funnel-block")!);if(original)node.innerHTML=safeInline(original.source);}const listHtml=safeInline(copy.innerHTML),listKey=listHtml.replace(/\s+/g," ").trim();if(!emittedPlain.has(listKey)){emittedPlain.add(listKey);result.push({tag:el.tagName.toLowerCase(),html:listHtml,sourceIds});}return;}
    const id=el.getAttribute("data-funnel-block"),block=id?blocks.get(id):undefined;
    if(block&&block.kind==="html"){
      const clean=safeInline(block.source);
      // The captured article has separate desktop/mobile author wrappers. Once
      // responsive wrappers are flattened, emitting both creates a duplicate.
      const plain=clean.replace(/<[^>]*>/g,"").replace(/\s+/g," ").trim();
      if(plain&&emittedPlain.has(plain))return;
      if(plain)emittedPlain.add(plain);
      if(/^(?:Door|Av )/i.test(plain)){
        if(emittedAuthors.has(plain)){
          // The mobile/desktop variants carry a duplicate portrait immediately
          // before the duplicate author line. Remove that orphan too.
          const previous=result[result.length-1];
          if(previous?.media) result.pop();
          return;
        }
        emittedAuthors.add(plain);
      }
      result.push({tag:/^H[1-6]$/.test(el.tagName)?el.tagName.toLowerCase():"p",html:clean,sourceId:block.id});return;
    }
    const media=el.getAttribute("data-funnel-media")||el.getAttribute("data-funnel-background");
    if(media){const mediaUrl=capture.media.find(ref=>ref.id===media)?.url||media;if(!emittedMediaUrls.has(mediaUrl)){emittedMediaUrls.add(mediaUrl);result.push({tag:"img",html:"",media});}}
    for(const child of [...el.children])visit(child);
  };
  for(const el of [...d.children])visit(el);
  return result;
}
function cleanTemplate(html:string) {
  const d=parseHTML(html).document;
  d.querySelectorAll("script,noscript,iframe,base,object,embed").forEach(e=>e.remove());
  d.querySelectorAll('link[as="script"]').forEach(e=>e.remove());
  d.querySelectorAll("picture > source").forEach(e=>e.remove());
  for(const el of [...d.querySelectorAll("*")])for(const a of [...el.attributes])if(/^on/i.test(a.name))el.removeAttribute(a.name);
  d.querySelectorAll("img").forEach(el=>{const src=el.getAttribute("data-src")||el.getAttribute("src");if(src)el.setAttribute("src",src.startsWith("//")?"https:"+src:src);el.removeAttribute("loading");el.classList.remove("lazyload");});
  return d;
}


export function composePages(sources:CapturedPage[],scope:number[],templates:TemplateSet,p:CompositionProduct,id:string,plans?:Record<number,CompositionPlan>):ComposedPage[] {
  const pages:ComposedPage[]=[];
  for(const competitor of scope)for(const page of finalPages) {
    const source=sources.find(s=>s.competitor===competitor&&s.page===page)?.capture;
    const problems:string[]=[];
    if(source&&!source.visualArchive)problems.push(`${templateName(page)} · Captura legada sem arquivo visual integral; esta composição não comprova fidelidade desktop/mobile. Recolhe a estrutura visual completa para a validar.`);
    if(!p.storeName)problems.push(`${templateName(page)} · footer: Store Name em falta na ficha do produto.`);
    const fixed=!["advertorial","content"].includes(page);
    if(fixed) {pages.push({competitor,page,directory:"",fixed:true,capture:{url:"",title:templateName(page),language:"",html:fixedTemplate(templates.html[page],page,p),css:"",blocks:[],media:[],limitations:problems}});continue;}
    const d=cleanTemplate(templates.html[page]);
    const blocks:TextBlock[]=[],media:PageCapture["media"]=[];
    let serial=0;
    const bind=(el:Element,html:string,role?:"headline"|"usp")=>{
      if(!html.replace(/<[^>]*>/g,'').trim()){el.replaceChildren();return;}
      const blockId="c"+(++serial);el.innerHTML=safeInline(names(html,p));el.setAttribute("data-funnel-block",blockId);
      blocks.push({id:blockId,source:el.innerHTML,kind:"html",section:templateName(page),...(role?{role}:{})});
    };
    const missing=(label:string)=>{problems.push(`${templateName(page)} · ${label}`);const el=d.createElement("p");el.className="composition-missing";el.textContent=label;return el;};
    const asset=(el:Element,url:string,label:string)=>{
      // Keep the original media node and its geometry when the approved file
      // is unavailable. A transparent pixel prevents a broken-image icon and
      // lets the template's width/height/aspect-ratio continue to reserve it.
      if(!url){
        el.setAttribute("src","data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'));
        el.setAttribute("data-missing-asset",label);
        problems.push(`${templateName(page)} · ${label}: asset em falta.`);
        return;
      }
      const key="m"+(media.length+1);media.push({id:key,url,kind:"image"});el.setAttribute("data-funnel-media",key);el.setAttribute("src","data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'));el.removeAttribute("data-src");el.removeAttribute("srcset");
    };
    const rawItems=source?extract(source):[];
    const planForPage=plans?.[competitor]?.pages[page as "advertorial"|"content"];
    const items=planForPage ? (()=>{const used=new Set<Editorial>();return planForPage.sections.flatMap(section=>section.map(token=>rawItems.find(item=>item.media===token||item.sourceId===token||item.sourceIds?.includes(token))).filter((item):item is Editorial=>Boolean(item)).filter(item=>!used.has(item)&&used.add(item)));})() : rawItems;
    const sourceMedia=(key:string)=>source?.media.find(m=>m.id===key)?.url??"";
    let advertorialMediaCount=0;
    const emit=(item:Editorial)=>{
      if(item.media){const img=d.createElement("img");img.className="composition-image";const useAuthor=page==="advertorial"&&Boolean(p.authorImage)&&advertorialMediaCount++===0;if(useAuthor)img.classList.add("composition-author-image");const mediaUrl=useAuthor?"project:"+p.authorImage:sourceMedia(item.media);asset(img,mediaUrl,`bloco ${item.media}`);return img;}
      const el=d.createElement(item.tag);bind(el,item.html,item.tag.startsWith("h")?"headline":undefined);return el;
    };
    const choose=(selector:string)=>{const el=d.querySelector(selector);if(!el)throw Error(`${templateName(page)} · template sem componente ${selector}.`);return el;};
    const route=(destination:FinalPage)=>`/api/workflows/${id}/translation/preview/${competitor}/${destination}`;
    if(page==="advertorial") {
      // Retain our navbar, 75/25 editorial/sidebar row, footer and bottom CTA.
      for(const selector of [".container_259380",".container_564983"])d.querySelector(selector)?.parentElement?.remove();
      // Navbar is a fixed editorial component. Never replace its logo with the
      // product logo; the template already contains the approved brand asset.
      const columns=choose(".el-855529 .section_row").querySelectorAll(":scope > .row-column");
      const editorialNav=d.querySelector(".section_wrapper_778015 .section_row");
      if(editorialNav){const facebookPill=d.createElement("div");facebookPill.className="composition-advertorial-facebook-pill";facebookPill.textContent="f  3 Miljoen Views op Facebook";editorialNav.appendChild(facebookPill);}
      if(columns.length!==2)throw Error("Advertorial · template sem colunas editoriais 75/25.");
      columns[0].replaceChildren();columns[0].setAttribute("data-component","article");
      if(!items.length)columns[0].appendChild(missing("corpo editorial em falta na captura."));
      // A section starts at an editorial heading, keeping paragraphs separate.
      let section=d.createElement("section");columns[0].appendChild(section);
      items.forEach((item,index)=>{
        if(index===0){
          const heading=d.createElement("h1");bind(heading,item.html,"headline");section.appendChild(heading);return;
        }
        if(index===1){
          const subtitle=d.createElement("p");subtitle.className="composition-advertorial-subtitle";bind(subtitle,item.html);section.appendChild(subtitle);return;
        }
        if(item.tag==="h2"){section=d.createElement("section");columns[0].appendChild(section);}section.appendChild(emit(item));
      });
      // Keep the template sidebar card (benefits, icons, spacing and CTA) and
      // fill only its authorized product fields.
      columns[1].setAttribute("data-component","product-sidebar");
      const sidebar=d.createElement("aside");sidebar.className="composition-advertorial-sidebar-card";
      const sidebarTitle=d.createElement("h2");sidebarTitle.textContent=`${p.productName}™`;sidebar.appendChild(sidebarTitle);
      const sidebarIntro=d.createElement("p");sidebarIntro.textContent="Aanbevolen door experts in Nederland en België";sidebar.appendChild(sidebarIntro);
      const sidebarStars=d.createElement("p");sidebarStars.className="composition-advertorial-stars";sidebarStars.textContent="★★★★★";sidebar.appendChild(sidebarStars);
      const sidebarImageNew=d.createElement("img");sidebarImageNew.className="composition-image";asset(sidebarImageNew,p.master?"project:"+p.master:"","sidebar · product");sidebar.appendChild(sidebarImageNew);
      const sideList=d.createElement("ul");
      const manualBenefits=["Al vanaf het eerste gebruik geen urineverlies meer!","Herstelt de controle over je blaas tot 97%","Geen zorgen meer over ongewild urineverlies","Klinisch getest en goedgekeurd door 193 Zweedse urologen","Geen Resultaat? Geld terug!"];
      for(const label of manualBenefits){const li=d.createElement("li");bind(li,label,"usp");sideList.appendChild(li);}
      sidebar.appendChild(sideList);
      const sideCta=d.createElement("a");sideCta.className="composition-cta";sideCta.href=route("content");sideCta.textContent="Bekijk beschikbaarheid";sidebar.appendChild(sideCta);
      columns[1].replaceChildren(sidebar);
      const sidebarName=d.querySelector(".el-446657 .paragraph-inner");
      if(sidebarName)sidebarName.innerHTML=`<p><strong>${text(p.productName)}</strong><strong style="background-color: transparent; font-size: 28px;">™</strong></p>`;
      const sidebarImage=d.querySelector(".el-655614 img");
      if(sidebarImage)asset(sidebarImage,p.master?"project:"+p.master:"","sidebar · produto");
      for(const a of [...choose(".el-249532").querySelectorAll("a")])a.setAttribute("href",route("content"));
    } else {
      if(page==="content") {
        // The hand-built reference uses one clean, full-width sales composition.
        // The old path kept nested sample columns and anchored the hero in the
        // right column, which is why the left image disappeared.
        const main=d.querySelector("main.main-wrapper"),navbar=main?.querySelector(".section_wrapper_610469"),footerWrapper=main?.querySelector(".section_wrapper_94352");
        const footer=footerWrapper?.querySelector(".container_106691")?.parentElement||footerWrapper;
        if(!main||!navbar||!footer)throw Error("Sales Page · navbar/footer do template em falta.");
        const byId=(id:string)=>items.find(i=>i.sourceId===id);
        const headingItem=byId("b3")||byId("b15")||items.find(i=>i.tag.startsWith("h"));
        const heroFields=p.heroUsps?.map((source,index)=>({id:`profile-usp-${index}`,source}))||(source?.blocks.filter(b=>b.role==="usp")||[]).slice(0,5);
        const heroSection=d.createElement("section");heroSection.className="composition-sales-hero";heroSection.setAttribute("data-component","product-hero");
        const heroInner=d.createElement("div");heroInner.className="composition-sales-hero-inner";heroSection.appendChild(heroInner);
        const imageBox=d.createElement("div");imageBox.className="composition-sales-hero-media";const mainImage=d.createElement("img");mainImage.className="composition-image";asset(mainImage,p.heroImage?"project:"+p.heroImage:p.master?"project:"+p.master:"","hero · produto");imageBox.appendChild(mainImage);heroInner.appendChild(imageBox);
        const heroCopy=d.createElement("div");heroCopy.className="composition-sales-hero-copy";
        const mainHeading=d.createElement("h1");bind(mainHeading,p.heroHeading||headingItem?.html||text(p.productName),"headline");heroCopy.appendChild(mainHeading);
        const offerRow=d.createElement("div");offerRow.className="composition-sales-offer-row";
        if(p.compareAtPrice){const compare=d.createElement("s");bind(compare,p.compareAtPrice);compare.className="composition-sales-compare";offerRow.appendChild(compare);}
        if(!p.price)problems.push("sales-page · hero · preço da nossa oferta em falta.");
        const price=d.createElement("strong");bind(price,p.price||"hero · preço da nossa oferta em falta.");price.className="composition-sales-price";offerRow.appendChild(price);
        const offerPill=d.createElement("span");offerPill.className="composition-sales-offer";bind(offerPill,p.offerText||byId("b5")?.html||"Oferta limitada");offerRow.appendChild(offerPill);heroCopy.appendChild(offerRow);
        const benefits=d.createElement("ul");benefits.className="composition-sales-usps";for(const field of heroFields){const li=d.createElement("li");bind(li,field.source,"usp");benefits.appendChild(li);}heroCopy.appendChild(benefits);
        const buy=d.createElement("a");buy.className="composition-cta composition-sales-cta";buy.setAttribute("href",route("checkout"));bind(buy,p.ctaText||"Bestel nu met 50% korting →");heroCopy.appendChild(buy);
        const sub=d.createElement("p");sub.className="composition-sales-subheadline";bind(sub,p.heroSubheadline||"Actie eindigt vandaag om 23:59");heroCopy.appendChild(sub);
        const trust=d.createElement("div");trust.className="composition-sales-trust";trust.textContent="iDEAL · Bancontact · PostNL · Thuiswinkel";heroCopy.appendChild(trust);
        const testimonial=byId("b2");if(testimonial){const quote=d.createElement("blockquote");quote.className="composition-sales-testimonial";bind(quote,testimonial.html);heroCopy.appendChild(quote);}heroInner.appendChild(heroCopy);
        const body=d.createElement("div");body.className="composition-sales-body image-text-left image-text-right";body.setAttribute("data-component","sales-body");
        const sections=planForPage?.sections?.map(section=>section.map(token=>items.find(item=>item.media===token||item.sourceId===token||item.sourceIds?.includes(token))).filter((item):item is Editorial=>Boolean(item)))||[items.filter(item=>item!==headingItem&&!heroFields.some(field=>field.id===item.sourceId))];
        sections.forEach((group,index)=>{if(!group.length)return;const section=d.createElement("section");section.className="composition-sales-body-section";const title=group.find(item=>item.sourceId&&source?.blocks.find(b=>b.id===item.sourceId)?.role==="headline");const textBox=d.createElement("div");textBox.className="composition-sales-body-copy";for(const item of group){if(item!==title)textBox.appendChild(emit(item));}if(title){const h=d.createElement("h2");bind(h,title.html,"headline");textBox.prepend(h);}const picture=group.find(item=>item.media);if(picture){const mediaBox=d.createElement("div");mediaBox.className="composition-sales-body-media";const img=d.createElement("img");img.className="composition-image";asset(img,sourceMedia(picture.media!),`body · imagem ${index+1}`);mediaBox.appendChild(img);section.appendChild(index%2?textBox:mediaBox);section.appendChild(index%2?mediaBox:textBox);}else section.appendChild(textBox);body.appendChild(section);});
        // The Sales Page header is the product storefront header. The
        // advertorial keeps the editorial Louvidian header in its own branch.
        for(const logo of [...navbar.querySelectorAll("img")])
          asset(logo,p.logo?"project:"+p.logo:"","navbar · logo");
        main.replaceChildren(navbar,heroSection,body,footer);
      } else {
      const hero=choose(".container_765615");hero.setAttribute("data-component","product-hero");
      const contentColumn=choose(".el-337018 .section_row > .row-column");
      const left=d.querySelector(".container_684542")?.parentElement?.outerHTML;
      const right=d.querySelector(".container_194387")?.parentElement?.outerHTML;
      if(!left||!right)throw Error("Sales Page · blocos de duas colunas em falta no template.");
      const heroWrapper=hero.parentElement!;
      contentColumn.replaceChildren(heroWrapper);
      // Populate our hero, never transplant the competitor hero layout.
      const sourceDocument=source?parseHTML(`<html>${source.html}</html>`).document:undefined;
      const sourceHeroHeading=source?.blocks.find(b=>b.role==="headline");
      const headingItem=items.find(i=>i.tag==="h1")
        || (sourceHeroHeading ? {tag:"h1",html:safeInline(sourceHeroHeading.source),sourceId:sourceHeroHeading.id} : undefined)
        || items.find(i=>
        /[™®|]/.test(i.html)&&i.html.replace(/<[^>]*>/g,"").length>35&&i.html.replace(/<[^>]*>/g,"").length<240
      );
      // Only map explicit product benefits. Comparison-table labels must never
      // become hero USPs simply because they are a compact five-row group.
      const heroFields=source?.blocks.filter(b=>{
        if(b.role!=="usp")return false;
        const el=sourceDocument?.querySelector(`[data-funnel-block="${b.id}"]`);
        if(el?.closest('table,[role="table"],.comparison-table,.comparison'))return false;
        return !/^\s*(others?|andere[n]?|alternatieven)\s*$/i.test(b.source.replace(/<[^>]*>/g,""));
      }).slice(0,5)||[];
      const offer=d.createElement("div");offer.setAttribute("data-component","offer");
      if(p.price) {const price=d.createElement("p");bind(price,text(p.price));offer.appendChild(price);if(p.compareAtPrice){const compare=d.createElement("s");bind(compare,text(p.compareAtPrice));offer.prepend(compare);}}
      else offer.appendChild(missing("hero · preço da nossa oferta em falta."));
      hero.appendChild(offer);
      const groups:Editorial[][]=[];let group:Editorial[]=[];
      for(const item of items){if(item===headingItem||heroFields.some(b=>b.id===item.sourceId))continue;if(/^h[1-3]$/.test(item.tag)&&group.length){groups.push(group);group=[];}group.push(item);}if(group.length)groups.push(group);
      let visualIndex=0;
      groups.forEach((g,index)=>{
        if(!g.some(i=>i.media)) {
          const section=d.createElement("section"),heading=g.find(i=>/^h[1-6]$/.test(i.tag))?.html||"";
          const fn=/faq|veelgestelde|questions|vragen|fragen|perguntas/i.test(heading)?"faq":/reviews|ervaringen|testimon|beoordelingen/i.test(heading)?"reviews":"editorial-text";
          section.className="composition-text";section.setAttribute("data-component",fn);
          for(const item of g)section.appendChild(emit(item));contentColumn.appendChild(section);return;
        }
        const side=visualIndex++%2;
        const temp=d.createElement("div");temp.innerHTML=side?right:left;const card=temp.firstElementChild!;card.setAttribute("data-component",side?"image-text-right":"image-text-left");
        // Scope cloned template styles/IDs so repeated components stay independent.
        let markup=card.outerHTML;const identifiers=new Set(markup.match(/(?:el-|container_|container-wrapper-)[0-9]+/g)||[]);
        for(const token of identifiers)markup=markup.split(token).join(token+"-block"+index);
        temp.innerHTML=markup;const component=temp.firstElementChild!;
        const paragraph=component.querySelector(".paragraph-inner");const title=component.querySelector(".headline-inner");
        if(!paragraph||!title)throw Error("Sales Page · campos de conteúdo em falta no componente.");
        component.querySelectorAll("a").forEach(el=>{if(el.querySelector("img"))el.replaceWith(...el.childNodes);else el.remove();});
        component.querySelectorAll(".paragraph-inner").forEach(el=>{if(el!==paragraph)el.remove();});
        const titleItem=g.find(i=>/^h[1-6]$/.test(i.tag));
        if(titleItem)bind(title,titleItem.html,"headline");else title.replaceChildren();
        paragraph.replaceChildren();for(const item of g)if(item!==titleItem&&!item.media)paragraph.appendChild(emit(item));
        const picture=g.find(i=>i.media),img=component.querySelector("img");
        if(img){if(picture)asset(img,sourceMedia(picture.media!),`bloco ${index+1} · imagem`);else img.remove();}
        for(const extra of g.filter(i=>i.media&&i!==picture))paragraph.appendChild(emit(extra));
        contentColumn.appendChild(component);
      });
      d.querySelector(".el-550417")?.parentElement?.remove();
      // Keep our footer, remove template example FAQ/benefits.
      const footer=choose(".container_106691").parentElement!;
      const faq=choose(".el-94352");faq.replaceChildren(footer);
      d.querySelector(".el-901485")?.parentElement?.remove();
      d.querySelector(".el-158235")?.parentElement?.remove();
      // The reference hero contains executable/sample HTML widgets as well as
      // named fields. Refill its two native columns, not just visible paragraphs.
      const heroContainer=hero.querySelector(".container.el-765615");
      const heroColumns=heroContainer?[...heroContainer.children].filter(el=>el.classList.contains("container-box")):[];
      if(heroColumns.length!==2)throw Error("Sales Page · hero: duas colunas em falta no template.");
      heroColumns.forEach(el=>el.replaceChildren());
      const mainImage=d.createElement("img");mainImage.className="composition-image";asset(mainImage,p.master?"project:"+p.master:"","hero · produto");heroColumns[0].appendChild(mainImage);
      const mainHeading=d.createElement("h1");bind(mainHeading,headingItem?.html||text(p.productName),"headline");heroColumns[1].appendChild(mainHeading);
      if(p.description){const description=d.createElement("p");bind(description,text(p.description));heroColumns[1].appendChild(description);}
      const benefits=d.createElement("ul");
      for(const field of heroFields){const li=d.createElement("li");bind(li,field.source,"usp");benefits.appendChild(li);}
      heroColumns[1].appendChild(benefits);
      heroColumns[1].appendChild(offer);
      const buy=d.createElement("a");buy.className="btn composition-cta";buy.setAttribute("href",route("checkout"));bind(buy,"Bekijk aanbod");heroColumns[1].appendChild(buy);
      // Sales navbar remains the fixed template component.
      }
    }
    // Product and store fields in our navigation/footer are content fields too.
    d.body.innerHTML=names(d.body.innerHTML,p);
    for(const el of [...d.querySelectorAll(".paragraph-inner,.btn-headline")])if(!el.hasAttribute("data-funnel-block")&&!el.querySelector("[data-funnel-block]")&&el.textContent?.trim())bind(el,el.innerHTML);
    d.querySelectorAll('a[href="#next-step"]').forEach(a=>a.setAttribute("href",route("checkout")));
    const style=d.createElement("style");style.textContent=`:root{--composition-brand:${/^#[a-f0-9]{3,8}$/i.test(p.colour)?p.colour:"#36573b"}}.btn{background:var(--composition-brand)!important}.composition-image,[data-component=product-sidebar] img{max-width:100%;height:auto}.composition-image[data-missing-asset],[data-component=product-sidebar] img[data-missing-asset]{display:block;width:100%;min-height:180px;height:220px;object-fit:contain;background:transparent}.composition-missing{padding:12px;border:1px solid #d99;background:#fff3e8;color:#702b00}.composition-image{border-radius:12px}.composition-text,[data-component=article]{font-family:Poppins,sans-serif;font-size:18px;line-height:1.6}.composition-text{width:100%;margin:24px 0}.composition-text p,[data-component=article] p{margin:0 0 16px}.composition-advertorial-subtitle{background:#fffbdc;padding:8px 12px;font-size:18px}.composition-text h2,[data-component=article] h2{font-size:26px}[data-component=article] h1{font-size:35px;line-height:1.15;margin:0 0 12px}@media(max-width:767px){[data-component=article] h1{font-size:26px}.composition-image[data-missing-asset],[data-component=product-sidebar] img[data-missing-asset]{min-height:140px;height:180px}}`;
    d.head.appendChild(style);
    const authorStyle=d.createElement("style");authorStyle.textContent=`.composition-author-image{width:62px!important;height:62px!important;object-fit:cover!important;border-radius:50%!important;display:inline-block!important;vertical-align:middle;margin:12px 16px 12px 40px}.composition-author-image + p{display:inline-block;vertical-align:middle;margin:0!important}.composition-advertorial-stars{color:#e2a41d;letter-spacing:2px}.composition-advertorial-facebook-pill{position:absolute;right:24px;top:15px;background:#fff;border:1px solid #ddd;border-radius:22px;padding:10px 18px;font:14px Poppins,sans-serif;box-shadow:0 1px 5px #0001}.section_wrapper_778015 .section_row{position:relative}@media(max-width:767px){.composition-advertorial-facebook-pill{right:10px;top:8px;font-size:10px;padding:6px 9px}}`;d.head.appendChild(authorStyle);
    const visualMatchStyle=d.createElement("style");visualMatchStyle.textContent=`.composition-sales-hero-media img{aspect-ratio:1/1}.composition-sales-offer{background:#e31e3c}.composition-sales-usps li{position:relative;padding-left:28px}.composition-sales-usps li::before{content:'✓';position:absolute;left:0;top:2px;width:16px;height:16px;line-height:13px;border:2px solid #5e78b2;border-radius:50%;color:#5e78b2;font-weight:700;text-align:center}.composition-sales-usps li::first-letter{color:inherit}`;d.head.appendChild(visualMatchStyle);
    const compositionLayoutStyle=d.createElement("style");compositionLayoutStyle.textContent=`.composition-advertorial-sidebar-card{background:#fff;border:1px solid #ddd;border-radius:10px;box-shadow:0 2px 8px #0001;padding:14px;position:sticky;top:18px;text-align:center;font-family:Poppins,sans-serif}.composition-advertorial-sidebar-card h2{font-size:20px;margin:2px 0 8px}.composition-advertorial-sidebar-card p{font-size:12px;line-height:1.35}.composition-advertorial-sidebar-card img{width:100%;max-height:230px;object-fit:contain}.composition-advertorial-sidebar-card ul{list-style:none;padding:0;text-align:left;font-size:13px;line-height:1.35}.composition-advertorial-sidebar-card li{margin:8px 0}.composition-advertorial-sidebar-card li::before{content:'✓';color:#111;margin-right:6px;font-weight:700}.composition-advertorial-sidebar-card .composition-cta{display:block;font-size:14px;padding:10px 8px;background:#5e78b2;border-radius:4px}.composition-sales-body-section:not(:has(.composition-sales-body-media)){display:block;max-width:820px;margin-left:auto;margin-right:auto}.composition-sales-body-section:not(:has(.composition-sales-body-media)) .composition-sales-body-copy{max-width:820px;margin:0 auto}@media(max-width:767px){.composition-advertorial-sidebar-card{position:static}.composition-advertorial-sidebar-card img{max-height:220px}}`;d.head.appendChild(compositionLayoutStyle);d.title=p.productName;
    const heroStyle=d.createElement("style");heroStyle.textContent=`[data-component=product-hero]>.container{display:grid!important;grid-template-columns:1fr 1fr;gap:32px;align-items:center}[data-component=product-hero]>.container>.container-box{width:100%!important;min-width:0}[data-component=product-hero] img{display:block;width:100%;max-height:620px;object-fit:contain}[data-component=product-hero] h1{font-family:Poppins,sans-serif;font-size:28px;line-height:1.25}[data-component=product-hero] li{font-family:Poppins,sans-serif;font-size:18px;margin:12px 0}.composition-cta{display:inline-block;padding:16px 24px;color:white;text-decoration:none;border-radius:8px}.composition-cta *{color:inherit}.composition-sales-hero{background:#fff;border-top:1px solid #eee}.composition-sales-hero-inner{max-width:1170px;margin:0 auto;padding:24px 12px 34px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:30px;align-items:start}.composition-sales-hero-media{display:flex;align-items:center;justify-content:center;min-height:400px}.composition-sales-hero-media img{width:100%;max-height:600px;object-fit:cover;border-radius:14px}.composition-sales-hero-copy{padding:18px 12px 0;text-align:left}.composition-sales-hero-copy h1{font-family:Poppins,sans-serif;font-size:32px;line-height:1.18;margin:0 0 18px;font-weight:700}.composition-sales-offer-row{display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin:8px 0 18px}.composition-sales-price{font-size:30px;color:#c8102e}.composition-sales-compare{font-size:20px;color:#777}.composition-sales-offer{display:inline-block;background:#5e78b2;color:#fff;border-radius:28px;padding:10px 24px;font-weight:700;font-size:18px;min-width:230px;text-align:center}.composition-sales-usps{list-style:none;padding:0;margin:0 0 20px}.composition-sales-usps li{font-family:Poppins,sans-serif;font-size:18px;line-height:1.45;margin:12px 0;color:#242b33}.composition-sales-usps li::first-letter{color:#5e78b2}.composition-sales-usps li span{color:#5e78b2!important;font-weight:700}.composition-sales-cta{display:block;background:#5e78b2!important;border-radius:28px;text-align:center;font-family:Poppins,sans-serif;font-weight:700;font-size:20px;padding:15px 20px;margin:12px 0;color:#fff!important}.composition-sales-subheadline{text-align:center;font-style:italic;margin:8px 0;color:#333}.composition-sales-trust{text-align:center;font-size:12px;color:#59606a;margin:12px 0}.composition-sales-testimonial{margin:18px 0 0;padding:14px 18px;border-radius:18px;background:#f0eeee;font-size:14px;line-height:1.4}.composition-sales-body{max-width:1170px;margin:0 auto;padding:22px 18px 50px}.composition-sales-body-section{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:36px;align-items:center;padding:38px 0;border-top:1px solid #eee}.composition-sales-body-copy{font-family:Poppins,sans-serif;font-size:18px;line-height:1.55}.composition-sales-body-copy h2{font-size:28px;line-height:1.2;margin:0 0 14px}.composition-sales-body-media img{width:100%;max-height:580px;object-fit:cover;border-radius:14px}.composition-sales-body-section:nth-child(even) .composition-sales-body-copy{order:2}.composition-sales-body-section:nth-child(even) .composition-sales-body-media{order:1}@media(max-width:767px){[data-component=product-hero]>.container{grid-template-columns:1fr;gap:20px}[data-component=product-hero] img{max-height:400px}[data-component=product-hero] h1{font-size:26px}.composition-sales-hero-inner{grid-template-columns:1fr;gap:12px;padding:12px 10px 24px}.composition-sales-hero-media{min-height:0}.composition-sales-hero-media img{max-height:none}.composition-sales-hero-copy{padding:0 8px}.composition-sales-hero-copy h1{font-size:28px}.composition-sales-price{font-size:26px}.composition-sales-offer{min-width:0;flex:1}.composition-sales-usps li{font-size:17px}.composition-sales-body{padding:10px}.composition-sales-body-section{grid-template-columns:1fr;gap:18px;padding:28px 0}.composition-sales-body-section:nth-child(even) .composition-sales-body-copy,.composition-sales-body-section:nth-child(even) .composition-sales-body-media{order:initial}}`;d.head.appendChild(heroStyle);
    const finalVisualStyle=d.createElement("style");finalVisualStyle.textContent=`.composition-sales-offer{background:#e31e3c!important}.composition-sales-usps li strong:first-child{font-size:0}`;d.head.appendChild(finalVisualStyle);
    pages.push({competitor,page,fixed:false,directory:"",capture:{url:source?.url??"",title:p.productName,language:source?.language??"",html:"<!doctype html>\n"+d.documentElement.outerHTML,css:"",blocks,media,limitations:problems}});
   }
   return pages;
}

/** Point every composed image at its approved file (data-funnel-media → asset URL). */
function applyMedia(d:Document,capture:PageCapture,media:Record<string,string>){
  for(const ref of capture.media){
    const elements=[...d.querySelectorAll(`[data-funnel-media="${ref.id}"],[data-funnel-background="${ref.id}"]`)];if(!elements.length)continue;
    const normalizeUrl=(value:string)=>{try{return decodeURIComponent(value).replace(/^https?:\/\//i,"").replace(/\?.*$/,"" ).toLowerCase();}catch{return value.toLowerCase();}};
    const equivalent=capture.media.find(other=>other.id!==ref.id&&normalizeUrl(other.url)===normalizeUrl(ref.url)&&media[other.id]);
    const resolved=media[ref.id]||equivalent&&media[equivalent.id];
    for(const el of elements){if(resolved){if(el.hasAttribute('data-funnel-background'))el.setAttribute('style',(el.getAttribute('style')||'')+`;background-image:url("${resolved}")`);else el.setAttribute("src",resolved);}else{el.setAttribute("alt",'');el.setAttribute("data-missing-asset",ref.id);}}
  }
}
/** Checkout, upsell and thank-you pages are not translated, but their images still
 *  point at our files: the logo placed in section 4 was blank (Zenvia, 2026-12-18). */
export function renderFixedPage(capture:PageCapture,media:Record<string,string>){
  if(!capture.media.length)return capture.html;
  const d=parseHTML(capture.html).document;applyMedia(d,capture,media);
  return "<!doctype html>\n"+d.documentElement.outerHTML;
}
/** Numbers in the market's format, outside tags only: "4.8/5" → "4,8/5" and "12,689" → "12.689"
 *  where the decimal mark is a comma (the user fixed both by hand on Signals Remover, 2026-12-20). */
export function localNumbers(html:string,locale:string){
  if(/^en\b/i.test(locale))return html;
  return html.split(/(<[^>]*>)/).map(part=>part.startsWith('<')?part:part
    .replace(/(?<![\d.,])(\d)\.(\d)(?=\s?\/\s?5\b)/g,'$1,$2')
    .replace(/(?<![\d.,])(\d{1,3})((?:,\d{3})+)(?![\d,]|\.\d)/g,(_,a,b)=>a+b.replace(/,/g,'.'))).join('');
}
/** Apply translation only to composed fields; template layout and links survive. */
export function renderComposedPage(capture:PageCapture,translations:Record<string,string>,locale:string,media:Record<string,string>) {
  const d=capture.visualVariants?parseHTML(capture.html).document:cleanTemplate(capture.html);d.documentElement.lang=locale;
  for(const block of capture.blocks) {
    if(translations[block.id]===undefined)throw Error("Tradução em falta: "+block.id);
    const selector=block.kind==='html'?`[data-funnel-block="${block.id}"],[data-funnel-text~="${block.id}"]`:`[data-funnel-${block.attribute}="${block.id}"]`;
    for(const element of [...d.querySelectorAll(selector)])applyBlock(d,block.kind==='html'?{...block,textNode:element.hasAttribute('data-funnel-text-'+block.id)?Number(element.getAttribute('data-funnel-text-'+block.id)):undefined}:block,localNumbers(translations[block.id],locale),element);
  }
  applyMedia(d,capture,media);
  if(capture.approvedFacts?.productName){
    const name=capture.approvedFacts.productName.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const repeated=new RegExp('^((?:\\s*<[^>]+>)*\\s*)'+name+'[™®]?(?=\\s|<|$)\\s*(?:[—–:-]|\\|)?\\s*','i');
    const labelled=new RegExp('^'+name+'[™®]?\\s*\\|','i');
    for(const field of d.querySelectorAll('[data-funnel-block],[data-funnel-text]')){
      const heading=field.parentElement?.closest('p,h1,h2,h3');
      const before=heading?.innerHTML.slice(0,heading.innerHTML.indexOf(field.outerHTML)).replace(/<[^>]*>/g,'').trim()||'';
      if(heading&&heading!==field&&labelled.test(before))
        field.innerHTML=field.innerHTML.replace(repeated,'$1');
    }
  }
  if(capture.approvedFacts){const facts=capture.approvedFacts,walker=d.createTreeWalker(d.body,4);let node:Node|null;while((node=walker.nextNode())){if(node.parentElement?.closest('style,script'))continue;let value=node.nodeValue||'';// Copied competitor text must not send customers to the competitor's inbox.
if(facts.storeEmail&&node.parentElement?.closest('[data-funnel-block],[data-funnel-text]'))value=value.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,e=>e.toLowerCase()===facts.storeEmail!.toLowerCase()?e:facts.storeEmail!);if(facts.sourceBrand)value=value.replace(new RegExp(facts.sourceBrand.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),()=>facts.productName);if(facts.bundleText)value=value.replace(/\b\d+\s*\+\s*\d+\s*(?:gratis|free|gratuits?|gratuit[ae]|kostenlos)\b/gi,()=>facts.bundleText!);if(facts.guaranteeDays&&/garant|geld.?terug|money.?back|pengarna|rückgabe|rembours/i.test(node.parentElement?.textContent||''))value=value.replace(/\b\d+(?=[ -]*(?:dagen|days|tage|jours|dias|dagars)\b)/gi,String(facts.guaranteeDays));node.nodeValue=value;}}
  if(capture.approvedFacts?.storeEmail)for(const a of [...d.querySelectorAll('[data-original-href^="mailto:"],a[href^="mailto:"]')])for(const attr of ['href','data-original-href'])if(/^mailto:/i.test(a.getAttribute(attr)||''))a.setAttribute(attr,'mailto:'+capture.approvedFacts.storeEmail);
  for(const root of d.querySelectorAll('[data-font-aliases]'))applyInlineFontAliases(root,JSON.parse(root.getAttribute('data-font-aliases')||'{}'),root.hasAttribute('data-library-component')?root:undefined);
  return "<!doctype html>\n"+d.documentElement.outerHTML;
}
