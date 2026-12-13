import { parseHTML } from "linkedom";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import type { CapturedPage, PageCapture, TextBlock } from "./funnelCapture.js";
import { applyBlock } from "./funnelPreview.js";
import type { CompositionPlan } from "./compositionPlan.js";

export const finalPages = ["advertorial","content","checkout","upsell-thank-you","upsell-purchase","thank-you"] as const;
export type FinalPage = typeof finalPages[number];
export const templateName = (page:FinalPage)=>page==="content"?"sales-page":page;
export interface ComposedPage {competitor:number;page:FinalPage;directory:string;capture:PageCapture;fixed:boolean}
export interface CompositionProduct {productName:string;storeName:string;colour:string;master:string;logo:string;price?:string;compareAtPrice?:string;description?:string}
export interface TemplateSet {html:Record<FinalPage,string>;fingerprint:string}
export async function loadTemplates(root:string):Promise<TemplateSet> {
  const html={} as Record<FinalPage,string>;
  for(const page of finalPages)html[page]=await readFile(path.join(root,"funnelish-library/Templates",templateName(page),"reference.html"),"utf8");
  let rules="";
  try { rules=await readFile(path.join(root,"funnelish-library/ADVERTORIAL_RULES.md"),"utf8"); }
  catch(e) { if((e as NodeJS.ErrnoException).code!=="ENOENT") throw e; }
  const implementation=await readFile(new URL("./templateComposition.ts",import.meta.url),"utf8");
  return {html,fingerprint:createHash("sha256").update(JSON.stringify(html)+rules+implementation).digest("hex")};
}
const text=(value:string)=>value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const names=(html:string,p:CompositionProduct)=>html.replace(/product[ _]?name/gi,()=>text(p.productName)).replace(/store[ _]?name/gi,()=>text(p.storeName||"[Store Name em falta]"));

/** Fixed pages are literal copies, including whitespace, except authorized names. */
export function fixedTemplate(html:string,page:FinalPage,p:CompositionProduct) {
  if(page!=="checkout")return names(html,p);
  // The actual Library checkout footer is the last section (el-263588).
  const marker=html.indexOf('section el-263588');
  if(marker<0)throw Error("Checkout · footer: componente el-263588 em falta no template.");
  const start=html.lastIndexOf("<div",marker), end=html.indexOf("<script",marker);
  if(start<0||end<0)throw Error("Checkout · footer: limites do template inválidos.");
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
  const visit=(el:Element)=>{
    if(el.matches("ul,ol")){const copy=el.cloneNode(true) as Element;const sourceIds=[...el.querySelectorAll("[data-funnel-block]")].map(node=>node.getAttribute("data-funnel-block")!).filter(Boolean);for(const node of [...copy.querySelectorAll("[data-funnel-block]")]){const original=blocks.get(node.getAttribute("data-funnel-block")!);if(original)node.innerHTML=safeInline(original.source);}result.push({tag:el.tagName.toLowerCase(),html:safeInline(copy.innerHTML),sourceIds});return;}
    const id=el.getAttribute("data-funnel-block"),block=id?blocks.get(id):undefined;
    if(block&&block.kind==="html"){result.push({tag:/^H[1-6]$/.test(el.tagName)?el.tagName.toLowerCase():"p",html:safeInline(block.source),sourceId:block.id});return;}
    const media=el.getAttribute("data-funnel-media")||el.getAttribute("data-funnel-background");
    if(media)result.push({tag:"img",html:"",media});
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
    if(!p.storeName)problems.push(`${templateName(page)} · footer: Store Name em falta na ficha do produto.`);
    const fixed=!["advertorial","content"].includes(page);
    if(fixed) {pages.push({competitor,page,directory:"",fixed:true,capture:{url:"",title:templateName(page),language:"",html:fixedTemplate(templates.html[page],page,p),css:"",blocks:[],media:[],limitations:problems}});continue;}
    const d=cleanTemplate(templates.html[page]);
    const blocks:TextBlock[]=[],media:PageCapture["media"]=[];
    let serial=0;
    const bind=(el:Element,html:string,role?:"headline"|"usp")=>{
      const blockId="c"+(++serial);el.innerHTML=safeInline(names(html,p));el.setAttribute("data-funnel-block",blockId);
      blocks.push({id:blockId,source:el.innerHTML,kind:"html",section:templateName(page),...(role?{role}:{})});
    };
    const missing=(label:string)=>{problems.push(`${templateName(page)} · ${label}`);const el=d.createElement("p");el.className="composition-missing";el.textContent=label;return el;};
    const asset=(el:Element,url:string,label:string)=>{
      if(!url){el.replaceWith(missing(label+": asset em falta."));return;}
      const key="m"+(media.length+1);media.push({id:key,url,kind:"image"});el.setAttribute("data-funnel-media",key);el.setAttribute("src","data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'));el.removeAttribute("data-src");el.removeAttribute("srcset");
    };
    const rawItems=source?extract(source):[];
    const planForPage=plans?.[competitor]?.pages[page as "advertorial"|"content"];
    const items=planForPage ? (()=>{const used=new Set<Editorial>();return planForPage.sections.flatMap(section=>section.map(token=>rawItems.find(item=>item.media===token||item.sourceId===token||item.sourceIds?.includes(token))).filter((item):item is Editorial=>Boolean(item)).filter(item=>!used.has(item)&&used.add(item)));})() : rawItems;
    const sourceMedia=(key:string)=>source?.media.find(m=>m.id===key)?.url??"";
    const emit=(item:Editorial)=>{
      if(item.media){const img=d.createElement("img");img.className="composition-image";asset(img,sourceMedia(item.media),`bloco ${item.media}`);return img;}
      const el=d.createElement(item.tag);bind(el,item.html,item.tag.startsWith("h")?"headline":undefined);return el;
    };
    const choose=(selector:string)=>{const el=d.querySelector(selector);if(!el)throw Error(`${templateName(page)} · template sem componente ${selector}.`);return el;};
    const route=(destination:FinalPage)=>`/api/workflows/${id}/translation/preview/${competitor}/${destination}`;
    if(page==="advertorial") {
      // Retain our navbar, 75/25 editorial/sidebar row, footer and bottom CTA.
      for(const selector of [".container_259380",".container_564983"])d.querySelector(selector)?.parentElement?.remove();
      for(const selector of [".el-778015 img",".el-286686 img"])d.querySelectorAll(selector).forEach(el=>asset(el,p.logo?"project:"+p.logo:"","navbar · logo"));
      const columns=choose(".el-855529 .section_row").querySelectorAll(":scope > .row-column");
      if(columns.length!==2)throw Error("Advertorial · template sem colunas editoriais 75/25.");
      columns[0].replaceChildren();columns[0].setAttribute("data-component","article");
      if(!items.length)columns[0].appendChild(missing("corpo editorial em falta na captura."));
      // A section starts at an editorial heading, keeping paragraphs separate.
      let section=d.createElement("section");columns[0].appendChild(section);
      for(const item of items){if(item.tag==="h2"){section=d.createElement("section");columns[0].appendChild(section);}section.appendChild(emit(item));}
      columns[1].replaceChildren();columns[1].setAttribute("data-component","product-sidebar");
      const image=d.createElement("img");asset(image,p.master?"project:"+p.master:"","sidebar · produto");columns[1].appendChild(image);
      const name=d.createElement("h3");bind(name,text(p.productName));columns[1].appendChild(name);
      for(const a of [...choose(".el-249532").querySelectorAll("a")])a.setAttribute("href",route("content"));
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
      const headingItem=items.find(i=>i.tag==="h1")||items.find(i=>
        /[™®|]/.test(i.html)&&i.html.replace(/<[^>]*>/g,"").length>35&&i.html.replace(/<[^>]*>/g,"").length<240
      );
      // Only map explicit product benefits. Comparison-table labels must never
      // become hero USPs simply because they are a compact five-row group.
      const heroFields=source?.blocks.filter(b=>{
        if(b.role!=="usp"||!items.some(i=>i.sourceId===b.id))return false;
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
      d.querySelectorAll(".el-610469 img").forEach(el=>asset(el,p.logo?"project:"+p.logo:"","navbar · logo"));
    }
    // Product and store fields in our navigation/footer are content fields too.
    d.body.innerHTML=names(d.body.innerHTML,p);
    for(const el of [...d.querySelectorAll(".paragraph-inner,.btn-headline")])if(!el.hasAttribute("data-funnel-block")&&!el.querySelector("[data-funnel-block]")&&el.textContent?.trim())bind(el,el.innerHTML);
    d.querySelectorAll('a[href="#next-step"]').forEach(a=>a.setAttribute("href",route(page==="advertorial"?"content":"checkout")));
    const style=d.createElement("style");style.textContent=`:root{--composition-brand:${/^#[a-f0-9]{3,8}$/i.test(p.colour)?p.colour:"#36573b"}}.btn{background:var(--composition-brand)!important}.composition-image,[data-component=product-sidebar] img{max-width:100%;height:auto}.composition-missing{padding:12px;border:1px solid #d99;background:#fff3e8;color:#702b00}.composition-image{border-radius:12px}.composition-text,[data-component=article]{font-family:Poppins,sans-serif;font-size:18px;line-height:1.6}.composition-text{width:100%;margin:24px 0}.composition-text p,[data-component=article] p{margin:0 0 16px}[data-component=article] h1{font-size:35px}.composition-text h2,[data-component=article] h2{font-size:26px}@media(max-width:767px){[data-component=article] h1{font-size:26px}}`;
    d.head.appendChild(style);d.title=p.productName;
    const heroStyle=d.createElement("style");heroStyle.textContent=`[data-component=product-hero]>.container{display:grid!important;grid-template-columns:1fr 1fr;gap:32px;align-items:center}[data-component=product-hero]>.container>.container-box{width:100%!important;min-width:0}[data-component=product-hero] img{display:block;width:100%;max-height:620px;object-fit:contain}[data-component=product-hero] h1{font-family:Poppins,sans-serif;font-size:28px;line-height:1.25}[data-component=product-hero] li{font-family:Poppins,sans-serif;font-size:18px;margin:12px 0}.composition-cta{display:inline-block;padding:16px 24px;color:white;text-decoration:none;border-radius:8px}.composition-cta *{color:inherit}@media(max-width:767px){[data-component=product-hero]>.container{grid-template-columns:1fr;gap:20px}[data-component=product-hero] img{max-height:400px}[data-component=product-hero] h1{font-size:26px}}`;d.head.appendChild(heroStyle);
    pages.push({competitor,page,fixed:false,directory:"",capture:{url:source?.url??"",title:p.productName,language:source?.language??"",html:"<!doctype html>\n"+d.documentElement.outerHTML,css:"",blocks,media,limitations:problems}});
  }
  return pages;
}

/** Apply translation only to composed fields; template layout and links survive. */
export function renderComposedPage(capture:PageCapture,translations:Record<string,string>,locale:string,media:Record<string,string>) {
  const d=cleanTemplate(capture.html);d.documentElement.lang=locale;
  for(const block of capture.blocks) {
    if(translations[block.id]===undefined)throw Error("Tradução em falta: "+block.id);
    applyBlock(d,block,translations[block.id]);
  }
  for(const ref of capture.media){const el=d.querySelector(`[data-funnel-media="${ref.id}"]`);if(!el)continue;if(media[ref.id])el.setAttribute("src",media[ref.id]);else{el.setAttribute("alt",`Asset em falta: ${ref.id}`);el.setAttribute("data-missing-asset",ref.id);}}
  return "<!doctype html>\n"+d.documentElement.outerHTML;
}
