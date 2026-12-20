import { createHash } from "node:crypto";
import type { CandidatePayload } from "./productResearchCandidates.js";

// Ad creatives from the Meta Ads Library are served from signed fbcdn URLs that
// expire after a few days. To keep the Product Research page showing images,
// the server copies each candidate image into its own storage when it is
// received. Only known image CDNs are fetched: this endpoint is public, so it
// must not be usable to make the server request arbitrary hosts.
const ALLOWED_HOSTS = [/(^|\.)fbcdn\.net$/i, /(^|\.)funnelish\.com$/i, /^cdn\.shopify\.com$/i];
const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 15000;
export const PRODUCT_RESEARCH_BUCKET = "product-research";

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif",
};

export function isCacheableImageUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && ALLOWED_HOSTS.some((pattern) => pattern.test(parsed.hostname));
  } catch { return false; }
}

export interface ImageStore {
  fetchImage(url: string): Promise<{ bytes: Uint8Array; contentType: string }>;
  upload(path: string, bytes: Uint8Array, contentType: string): Promise<string>;
}

export async function downloadImage(url: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  let current = url;
  let response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  for (let hops = 0; response.status >= 300 && response.status < 400; hops++) {
    const next = response.headers.get("location");
    if (!next || hops >= 3) throw Error("redirecionamentos a mais");
    current = new URL(next, current).href;
    if (!isCacheableImageUrl(current)) throw Error("redirecionado para um servidor não permitido");
    response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  }
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!EXTENSIONS[contentType]) throw Error(`tipo de ficheiro não suportado: ${contentType || "desconhecido"}`);
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) throw Error("imagem demasiado grande");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) throw Error("imagem vazia ou demasiado grande");
  return { bytes, contentType };
}

/** Returns a permanent URL for the image, or the original URL if it cannot be copied. */
export async function cacheImage(url: string | null, store: ImageStore): Promise<string | null> {
  if (!url || !isCacheableImageUrl(url)) return url;
  try {
    const { bytes, contentType } = await store.fetchImage(url);
    const parsed = new URL(url);
    const key = createHash("sha256").update(parsed.origin + parsed.pathname).digest("hex").slice(0, 32);
    return await store.upload(`candidates/${key}.${EXTENSIONS[contentType]}`, bytes, contentType);
  } catch (error) {
    console.warn(`[product-research] imagem não copiada (${(error as Error).message}): ${url}`);
    return url;
  }
}

export async function cacheCandidateImages(payload: CandidatePayload, store: ImageStore): Promise<CandidatePayload> {
  const products = await Promise.all(payload.products.map(async (item) => ({ ...item, imageUrl: await cacheImage(item.imageUrl, store) })));
  return { ...payload, products };
}
