import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// Read only the integration settings; do not activate unrelated legacy .env settings.
function setting(name: string): string {
  if (process.env[name] !== undefined) return process.env[name]!.trim();
  try {
    return (
      parseEnv(readFileSync(new URL("../../.env", import.meta.url), "utf8"))[
        name
      ] ?? ""
    ).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}
export const env = {
  get sheetsScriptUrl() { return setting("GOOGLE_SHEETS_SCRIPT_URL"); },
  get sheetsScriptToken() { return setting("GOOGLE_SHEETS_SCRIPT_TOKEN"); },
  get sheetsSpreadsheetId() { return setting("GOOGLE_SHEETS_SPREADSHEET_ID"); },
  get sheetsTabName() { return setting("GOOGLE_SHEETS_TAB_NAME"); },
  get sheetsClientEmail() { return setting("GOOGLE_SHEETS_CLIENT_EMAIL"); },
  get sheetsPrivateKey() { return setting("GOOGLE_SHEETS_PRIVATE_KEY").replace(/\\n/g, "\n"); },
  get adsAccountCurrency() { return setting("ADS_ACCOUNT_CURRENCY") || "EUR"; },
  get adsAccountTimeZone() { return setting("ADS_ACCOUNT_TIMEZONE") || "Europe/Amsterdam"; },
  get adsModelCacheVersion() { return setting("ADS_MODEL_CACHE_VERSION") || "configured-codex-v1"; },
  get productResearchApiKey() { return setting("PRODUCT_RESEARCH_API_KEY"); },
  /** Where "Terminar e arquivar" moves a product folder (Mac: the mounted SMB share). */
  get cortexArchiveDir() { return setting("CORTEX_ARCHIVE_DIR"); },
  get supabaseUrl() {
    return setting("SUPABASE_URL");
  },
  get supabaseKey() {
    return setting("SUPABASE_SERVICE_ROLE_KEY") || setting("SUPABASE_KEY");
  },
  get shopifyDomain() {
    return setting("SHOPIFY_SHOP_DOMAIN");
  },
  /** Store of one market only (SHOPIFY_SHOP_DOMAIN_NO); empty: the market uses the main store. */
  shopifyMarket(country: string) {
    const c = /^[A-Z]{2}$/.test(country) ? country : "";
    const own = (name: string) => (c ? setting(`${name}_${c}`) : "");
    return { domain: own("SHOPIFY_SHOP_DOMAIN"), token: own("SHOPIFY_ADMIN_ACCESS_TOKEN"), clientId: own("SHOPIFY_CLIENT_ID"), clientSecret: own("SHOPIFY_CLIENT_SECRET") };
  },
  get shopifyToken() {
    return setting("SHOPIFY_ADMIN_ACCESS_TOKEN");
  },
  get shopifyClientId() {
    return setting("SHOPIFY_CLIENT_ID");
  },
  get shopifyClientSecret() {
    return setting("SHOPIFY_CLIENT_SECRET");
  },
  get shopifyVersion() {
    return setting("SHOPIFY_API_VERSION") || "2026-10";
  },
  get jwtSecret() {
    return setting("JWT_SECRET");
  },
  get jwtIssuer() {
    return setting("JWT_ISSUER") || "cortex";
  },
  get jwtAudience() {
    return setting("JWT_AUDIENCE") || "cortex-web";
  },
  get adminEmail() {
    return setting("ADMIN_EMAIL").toLowerCase();
  },
  get appOrigin() {
    return setting("APP_ORIGIN").replace(/\/$/, "");
  },
  get adminCookieName() {
    return setting("ADMIN_COOKIE_NAME") || "cortex_session";
  },
  get adminSessionMaxAgeMs() {
    const value = Number(setting("ADMIN_SESSION_MAX_AGE_MS") || 604800000);
    return Number.isFinite(value) && value > 0 ? value : 604800000;
  },
  get adminSessionExpiresIn() {
    return setting("ADMIN_SESSION_EXPIRES_IN") || "7d";
  },
  get isProduction() {
    return setting("NODE_ENV") === "production";
  },
};
