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
  /** Upload an image to the account's image library; returns its public URL. */
  uploadImage(bytes: Buffer, name: string, contentType: string): Promise<string>;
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
  return {
    async get(path) {
      const response = await fetcher(FUNNELISH_API + path, { headers });
      if (!response.ok) throw Error(`Funnelish GET ${path}: HTTP ${response.status}`);
      return response.json();
    },
    async post(path, body) {
      const response = await fetcher(FUNNELISH_API + path, { method: "POST", headers, body: JSON.stringify(body) });
      const text = await response.text();
      let parsed: any = text;
      try { parsed = JSON.parse(text); } catch {}
      return { status: response.status, body: parsed };
    },
    async uploadImage(bytes, name, contentType) {
      const form = new FormData();
      form.append("image", new Blob([new Uint8Array(bytes)], { type: contentType }), name);
      const { "Content-Type": _json, ...auth } = headers;
      const response = await fetcher(FUNNELISH_API + "/images", { method: "POST", headers: auth, body: form });
      const text = await response.text();
      let url = "";
      try { url = JSON.parse(text).url ?? ""; } catch {}
      if (!response.ok || !/^https:\/\/[a-z0-9.-]*funnelish\.com\//.test(url)) throw Error(`Funnelish upload ${name}: HTTP ${response.status}`);
      return url;
    },
  };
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
