import { createHash } from "node:crypto";

export interface ReachInput {
  value: number;
  sourceUrl: string;
  observedAt: string;
  periodStart: string | null;
  periodEnd: string | null;
  scope: "ad" | "advertiser";
  adId: string | null;
}
export interface CandidateInput {
  name: string;
  adStartedOn?: string | null;
  brand: string | null;
  category: string | null;
  competitorUrl: string;
  advertorialUrl: string | null;
  salesPageUrl: string | null;
  metaAdsLibraryUrl: string | null;
  imageUrl: string | null;
  market: string;
  language: string | null;
  price: { amount: number; currency: string } | null;
  reach: ReachInput | null;
  summary: string;
  selectionReason: string;
  angles: string[];
  evidence: { url: string; note: string }[];
}
export interface CandidatePayload {
  runId: string;
  researchedAt: string;
  products: CandidateInput[];
}

const MAX = { short: 160, text: 5000, url: 2048, array: 20 };
function text(value: unknown, label: string, required = false, max = MAX.text): string | null {
  if (value === null || value === undefined || value === "") {
    if (required) throw Error(`${label} é obrigatório.`);
    return null;
  }
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw Error(`${label} deve ser texto com no máximo ${max} caracteres.`);
  return value.trim();
}
function url(value: unknown, label: string, required = false): string | null {
  const valueText = text(value, label, required, MAX.url);
  if (valueText === null) return null;
  let parsed: URL;
  try { parsed = new URL(valueText); } catch { throw Error(`${label} deve ser um URL válido.`); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password)
    throw Error(`${label} deve ser um URL HTTP/HTTPS válido sem credenciais.`);
  return parsed.href;
}
function date(value: unknown, label: string, required = true): string | null {
  const valueText = text(value, label, required, 80);
  if (valueText === null) return null;
  if (!Number.isFinite(Date.parse(valueText))) throw Error(`${label} deve ser uma data ISO válida.`);
  return new Date(valueText).toISOString();
}
function list(value: unknown, label: string, maxLength: number): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX.array) throw Error(`${label} deve ser uma lista com no máximo ${MAX.array} itens.`);
  return value.map((item, index) => text(item, `${label}[${index}]`, true, maxLength)!).filter(Boolean);
}

function adStartDate(value: unknown, label: string, researchedAt: string): string | null {
  const input = text(value, label, false, 10);
  if (input === null) return null;
  const timestamp = Date.parse(`${input}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || !Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== input)
    throw Error(`${label} deve ser uma data válida no formato YYYY-MM-DD.`);
  if (input > researchedAt.slice(0, 10)) throw Error(`${label} não pode ser posterior à data da pesquisa.`);
  return input;
}

export function normalizeCompetitorUrl(value: string) {
  const parsed = new URL(value);
  parsed.hash = "";
  for (const key of [...parsed.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|msclkid$)/i.test(key)) parsed.searchParams.delete(key);
  parsed.hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
  parsed.port = parsed.port === "80" && parsed.protocol === "http:" || parsed.port === "443" && parsed.protocol === "https:" ? "" : parsed.port;
  parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
  return parsed.href;
}

export function validateCandidatePayload(value: unknown): CandidatePayload {
  if (!value || typeof value !== "object") throw Error("O pedido deve ser um objeto JSON.");
  const input = value as Record<string, unknown>;
  const runId = text(input.runId, "runId", true, 160)!;
  const researchedAt = date(input.researchedAt, "researchedAt")!;
  if (!Array.isArray(input.products) || input.products.length > 5) throw Error("products deve conter entre 0 e 5 produtos.");
  const products = input.products.map((raw, index) => {
    if (!raw || typeof raw !== "object") throw Error(`products[${index}] é inválido.`);
    const item = raw as Record<string, unknown>;
    const adStartedOn = adStartDate(item.adStartedOn, `products[${index}].adStartedOn`, researchedAt);
    const competitorUrl = url(item.competitorUrl, `products[${index}].competitorUrl`, true)!;
    const reachRaw = item.reach;
    let reach: ReachInput | null = null;
    if (reachRaw !== null && reachRaw !== undefined) {
      if (typeof reachRaw !== "object") throw Error(`products[${index}].reach é inválido.`);
      const r = reachRaw as Record<string, unknown>;
      const valueNumber = r.value;
      if (!Number.isInteger(valueNumber) || (valueNumber as number) < 0) throw Error(`products[${index}].reach.value deve ser um inteiro não negativo.`);
      const scope = r.scope;
      if (scope !== "ad" && scope !== "advertiser") throw Error(`products[${index}].reach.scope deve ser ad ou advertiser.`);
      reach = {
        value: valueNumber as number,
        sourceUrl: url(r.sourceUrl, `products[${index}].reach.sourceUrl`, true)!,
        observedAt: date(r.observedAt, `products[${index}].reach.observedAt`)!,
        periodStart: r.periodStart === null ? null : date(r.periodStart, `products[${index}].reach.periodStart`, false),
        periodEnd: r.periodEnd === null ? null : date(r.periodEnd, `products[${index}].reach.periodEnd`, false),
        scope,
        adId: text(r.adId, `products[${index}].reach.adId`, false, 200),
      };
    }
    let price: CandidateInput["price"] = null;
    if (item.price !== null && item.price !== undefined) {
      if (typeof item.price !== "object") throw Error(`products[${index}].price é inválido.`);
      const p = item.price as Record<string, unknown>;
      if (typeof p.amount !== "number" || !Number.isFinite(p.amount) || p.amount < 0) throw Error(`products[${index}].price.amount é inválido.`);
      const currency = text(p.currency, `products[${index}].price.currency`, true, 3)!.toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) throw Error(`products[${index}].price.currency deve ser ISO 4217.`);
      price = { amount: Math.round(p.amount * 100) / 100, currency };
    }
    if (item.evidence !== undefined && (!Array.isArray(item.evidence) || item.evidence.length > MAX.array)) throw Error(`products[${index}].evidence deve ser uma lista válida.`);
    const evidence = (Array.isArray(item.evidence) ? item.evidence : []).map((entry, evidenceIndex) => {
      if (!entry || typeof entry !== "object") throw Error(`products[${index}].evidence[${evidenceIndex}] é inválido.`);
      const e = entry as Record<string, unknown>;
      return { url: url(e.url, `products[${index}].evidence[${evidenceIndex}].url`, true)!, note: text(e.note, `products[${index}].evidence[${evidenceIndex}].note`, true)! };
    });
    return {
      // Omit unknown dates from the normalized payload to preserve hashes of
      // legacy runs, which did not include this optional field.
      ...(adStartedOn === null ? {} : { adStartedOn }),
      name: text(item.name, `products[${index}].name`, true, MAX.short)!, brand: text(item.brand, `products[${index}].brand`, false, MAX.short), category: text(item.category, `products[${index}].category`, false, MAX.short),
      competitorUrl, advertorialUrl: url(item.advertorialUrl, `products[${index}].advertorialUrl`), salesPageUrl: url(item.salesPageUrl, `products[${index}].salesPageUrl`), metaAdsLibraryUrl: url(item.metaAdsLibraryUrl, `products[${index}].metaAdsLibraryUrl`), imageUrl: url(item.imageUrl, `products[${index}].imageUrl`),
      market: text(item.market, `products[${index}].market`, true, 16)!.toUpperCase(), language: text(item.language, `products[${index}].language`, false, 16), price, reach,
      summary: text(item.summary, `products[${index}].summary`, true)!, selectionReason: text(item.selectionReason, `products[${index}].selectionReason`, true)!, angles: list(item.angles, `products[${index}].angles`, MAX.short), evidence,
    } satisfies CandidateInput;
  });
  return { runId, researchedAt, products };
}

export function payloadHash(payload: CandidatePayload) {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
