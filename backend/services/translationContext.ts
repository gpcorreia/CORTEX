import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { readInputs, validateInputs } from "./inputs.js";
import { getMediaJob, type JobPaths } from "./mediaJobs.js";
import { getBrandState } from "./branding.js";
import { classifyTextBlocks, readPageCaptures } from "./funnelCapture.js";
import { loadTemplates, composePages } from "./templateComposition.js";
import { readFunnelInputs } from "./funnelInputs.js";
import { validateCompositionPlan, type CompositionPlan } from "./compositionPlan.js";

const sha = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/**
 * Translation starts only after the deterministic download and Brand & Media
 * stage are complete. The model translates text; the server rebuilds pages.
 */
export async function buildTranslationContext(
  id: string,
  paths: JobPaths,
  competitors?: number[],
) {
  const record = await readInputs(paths.inputsDir, id);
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
  const captured = (await readPageCaptures(media.projectPath)).filter((page) => {
    if (!scope.includes(page.competitor)) return false;
    if (page.competitor > inputs.competitors.length) return false;
    const expected = inputs.competitors[page.competitor - 1][
      page.page === "advertorial" ? "advertorialUrl" : "salesPageUrl"
    ];
    if (!expected) return false;
    return (page.capture.requestedUrl ?? page.capture.url).split("#")[0] ===
      expected.split("#")[0];
  }).map((page) => ({ ...page, capture: classifyTextBlocks(page.capture) }));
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
  const profileFile=path.join(media.projectPath,"run/product-profile.json");
  let profile:Record<string,string>={};
  try {profile=JSON.parse(await readFile(profileFile,"utf8"));}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
  const offer=await readFunnelInputs(id,paths);
  let heroOffer:{currency?:string;priceCents?:number;compareAtCents?:number}={};
  try{heroOffer=JSON.parse(await readFile(path.join(media.projectPath,"funil/hero-offer.json"),"utf8"));}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
  const money=(cents?:number)=>Number.isInteger(cents)&&cents!>0?new Intl.NumberFormat(inputs.locale,{style:"currency",currency:heroOffer.currency||inputs.currency}).format(cents!/100):undefined;
  let logoColour="";if(brand?.logo?.endsWith(".svg")){const svg=await readFile(path.join(media.projectPath,brand.logo),"utf8").catch(()=>"");logoColour=svg.match(/(?:fill|stroke)=["'](#[a-fA-F0-9]{6})["']/)?.[1]||"";}
  const product={productName:profile.productName||brand?.brandName||record.productName||"[Product Name em falta]",storeName:profile.storeName||"",colour:profile.colour||logoColour||"#36573b",master:brand?.master||"",logo:brand?.logo||"",price:profile.price||(offer?`${inputs.currency} ${offer.productPrice}`:money(heroOffer.priceCents)),compareAtPrice:profile.compareAtPrice||(offer?`${inputs.currency} ${offer.compareAtPrice}`:money(heroOffer.compareAtCents)),description:profile.description};
  const plans:Record<number,CompositionPlan>={};
  for(const competitor of scope){
    try { plans[competitor]=validateCompositionPlan(JSON.parse(await readFile(path.join(media.projectPath,"funil","composition",`competitor-${competitor}.json`),"utf8")),captured.filter(p=>p.competitor===competitor)); }
    catch(e){ if((e as NodeJS.ErrnoException).code!=="ENOENT") throw e; }
  }
  const pages=composePages(captured,scope,templates,product,id,plans);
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
  };
}

