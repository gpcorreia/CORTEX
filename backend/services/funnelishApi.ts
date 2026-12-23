import { gzipSync, gunzipSync } from "node:zlib";
import { FUNNELISH_APP, type FunnelishSession } from "./funnelishBrowser.js";

/**
 * Funnelish REST API as used by its own editor (editor.v2.funnelish.com).
 * The bearer token is taken from a request the logged-in app makes; it lives
 * in memory only and is never written to disk or logs.
 */
export const FUNNELISH_API = "https://api.funnelish.com/api/v1";
const EDITOR_ORIGIN = "https://editor.v2.funnelish.com";

export interface FunnelishApi {
  get<T = any>(path: string): Promise<T>;
  post<T = any>(path: string, body: unknown): Promise<{ status: number; body: T }>;
  put<T = any>(path: string, body: unknown): Promise<{ status: number; body: T }>;
  delete<T = any>(path: string): Promise<{ status: number; body: T }>;
  /** Upload an image to the account's image library (optionally into a folder); returns its public URL. */
  uploadImage(bytes: Buffer, name: string, contentType: string, folderId?: number): Promise<string>;
}

/** Read the bearer token from the app's own API traffic (in memory only). */
export async function captureToken(session: FunnelishSession, timeoutMs = 30_000): Promise<string> {
  const page = await session.context.newPage();
  try {
    const request = page.waitForRequest(
      (r) => r.url().startsWith(FUNNELISH_API) && /^Bearer\s+\S+/.test(r.headers()["authorization"] || ""),
      { timeout: timeoutMs },
    );
    await page.goto(FUNNELISH_APP + "/funnels", { waitUntil: "domcontentloaded" });
    const token = (await request).headers()["authorization"].replace(/^Bearer\s+/, "");
    return token;
  } finally {
    await page.close().catch(() => undefined);
  }
}

export function funnelishApi(token: string, fetcher: typeof fetch = fetch): FunnelishApi {
  const headers = {
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
    Origin: EDITOR_ORIGIN,
    Referer: EDITOR_ORIGIN + "/",
  };
  const request = async (method: string, path: string, init: RequestInit = {}) => {
    // Only reads can be repeated automatically. A failed write may already have succeeded.
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetcher(FUNNELISH_API + path, { ...init, method, signal: AbortSignal.timeout(method === "GET" ? 30_000 : 120_000) });
        if (method === "GET" && [408, 502, 503, 504].includes(response.status) && attempt < 2) {
          await response.body?.cancel();
        } else return response;
      } catch (error) {
        if (method !== "GET" || attempt >= 2) {
          const cause = (error as any)?.cause?.code || (error as Error)?.name || "network";
          throw new Error(`Funnelish ${method} ${path}: falha de ligação (${cause})${method === "GET" ? " após 3 tentativas de leitura" : "; envio não repetido automaticamente"}.`, { cause: error });
        }
      }
      await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
    }
  };
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await request(method, path, { headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await response.text();
    let parsed: any = text;
    try { parsed = JSON.parse(text); } catch {}
    return { status: response.status, body: parsed };
  };
  return {
    async get(path) {
      const response = await request("GET", path, { headers });
      if (!response.ok) throw Error(`Funnelish GET ${path}: HTTP ${response.status}`);
      return response.json();
    },
    post: (path, body) => send("POST", path, body),
    put: (path, body) => send("PUT", path, body),
    delete: (path) => send("DELETE", path),
    async uploadImage(bytes, name, contentType, folderId = 0) {
      const form = new FormData();
      form.append("image", new Blob([new Uint8Array(bytes)], { type: contentType }), name);
      const { "Content-Type": _json, ...auth } = headers;
      const response = await request("POST", `/images?folder_id=${folderId || 0}&funnel_id=0`, { headers: auth, body: form });
      const text = await response.text();
      let url = "";
      try { url = JSON.parse(text).url ?? ""; } catch {}
      if (!response.ok || !/^https:\/\/[a-z0-9.-]*funnelish\.com\//.test(url)) throw Error(`Funnelish upload ${name}: HTTP ${response.status}`);
      return url;
    },
  };
}

/**
 * The image library folder named after the product (the account keeps one per product, e.g.
 * "Veloma", "Liviara"); created when missing. Returns its id.
 */
export async function productImageFolder(api: FunnelishApi, name: string): Promise<number> {
  const wanted = name.trim();
  if (!wanted) return 0;
  const find = async () =>
    ((await api.get<{ id: number; name: string }[]>("/image-folders")) ?? []).find((f) => f.name.trim().toLowerCase() === wanted.toLowerCase());
  const existing = await find();
  if (existing) return existing.id;
  const created = await api.post<{ id?: number }>("/image-folders", { name: wanted });
  if (created.status >= 300) throw Error(`Funnelish: pasta de imagens "${wanted}" não criada (HTTP ${created.status}).`);
  const id = created.body?.id ?? (await find())?.id;
  if (!id) throw Error(`Funnelish: pasta de imagens "${wanted}" não encontrada depois de criada.`);
  return id;
}

/** Editor config: Base64 of the GZIP of the editor JSON. */
export const decodeConfig = (config: string) => JSON.parse(gunzipSync(Buffer.from(config, "base64")).toString("utf8"));
export const encodeConfig = (value: unknown) => gzipSync(Buffer.from(JSON.stringify(value), "utf8")).toString("base64");

export interface FunnelPageRef {
  page_id: number;
  step_id: number;
  name: string;
  ab_percent: number;
  last_revision_id: string;
}

export const listFunnelPages = (api: FunnelishApi, funnelId: string | number) =>
  api.get<FunnelPageRef[]>(`/wfunnels/${funnelId}/pages`);
export const listSteps = (api: FunnelishApi, funnelId: string | number) =>
  api.get<any[]>(`/wfunnels/${funnelId}/steps`);
export const getPage = (api: FunnelishApi, funnelId: string | number, stepId: string | number, pageId: string | number) =>
  api.get<any>(`/wfunnels/${funnelId}/steps/${stepId}/pages/${pageId}?blobs=true`);
