import { env } from "./env.js";

type ShopifyTokenResponse = {
  access_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
  error?: unknown;
  error_description?: unknown;
};

type CachedShopifyToken = {
  accessToken: string;
  refreshAt: number;
};

let cachedToken: CachedShopifyToken | undefined;
let pendingTokenRequest: Promise<string> | undefined;

export function shopifyConfiguration() {
  const domain = env.shopifyDomain.toLowerCase();
  const staticToken = env.shopifyToken;
  const clientId = env.shopifyClientId;
  const clientSecret = env.shopifyClientSecret;
  const hasClientCredentials = Boolean(clientId && clientSecret);

  if (!domain || (!staticToken && !hasClientCredentials))
    throw Object.assign(
      new Error(
        "Configura SHOPIFY_SHOP_DOMAIN e SHOPIFY_CLIENT_ID/SHOPIFY_CLIENT_SECRET (ou SHOPIFY_ADMIN_ACCESS_TOKEN) no .env.",
      ),
      { status: 503 },
    );
  if (Boolean(clientId) !== Boolean(clientSecret))
    throw Object.assign(
      new Error(
        "SHOPIFY_CLIENT_ID e SHOPIFY_CLIENT_SECRET têm de ser configurados em conjunto.",
      ),
      { status: 503 },
    );
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain))
    throw Object.assign(
      new Error(
        "SHOPIFY_SHOP_DOMAIN deve ser o domínio nome.myshopify.com, sem https://.",
      ),
      { status: 503 },
    );
  if (!/^\d{4}-(01|04|07|10)$/.test(env.shopifyVersion))
    throw Object.assign(new Error("SHOPIFY_API_VERSION inválida."), {
      status: 503,
    });

  return {
    domain,
    version: env.shopifyVersion,
    staticToken,
    clientId,
    clientSecret,
    hasClientCredentials,
  };
}

export function shopifyStatus() {
  const hasClientCredentials = Boolean(
    env.shopifyClientId && env.shopifyClientSecret,
  );
  return {
    configured: Boolean(
      env.shopifyDomain && (hasClientCredentials || env.shopifyToken),
    ),
    apiVersion: env.shopifyVersion,
    authentication: hasClientCredentials ? "client_credentials" : "static_token",
  };
}

export function clearShopifyTokenCache() {
  cachedToken = undefined;
  pendingTokenRequest = undefined;
}

async function requestClientCredentialsToken(
  request: typeof fetch,
): Promise<string> {
  const { domain, clientId, clientSecret } = shopifyConfiguration();
  let response: Response;

  try {
    response = await request(
      `https://${domain}/admin/oauth/access_token`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "client_credentials",
        }),
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      },
    );
  } catch {
    throw Object.assign(
      new Error("Não foi possível obter um access token do Shopify."),
      { status: 502 },
    );
  }

  let payload: ShopifyTokenResponse = {};
  try {
    payload = (await response.json()) as ShopifyTokenResponse;
  } catch {
    // The status-specific error below is intentionally safe and contains no secret.
  }

  if (!response.ok) {
    const shopifyReason =
      typeof payload.error_description === "string"
        ? payload.error_description.toLowerCase()
        : "";
    const reason = shopifyReason.includes("client secret")
      ? "O Client Secret está em falta ou não corresponde ao Client ID configurado."
      : shopifyReason.includes("app_not_installed") ||
          shopifyReason.includes("not installed")
        ? "A app não está instalada nesta loja."
        : shopifyReason.includes("client id")
          ? "O Client ID é inválido para esta app."
          : "Verifica o Client ID, o Client Secret e a instalação da app na loja.";
    throw Object.assign(
      new Error(
        `Shopify recusou a autenticação (HTTP ${response.status}). ${reason}`,
      ),
      { status: 502 },
    );
  }

  const accessToken =
    typeof payload.access_token === "string" ? payload.access_token : "";
  const expiresIn = Number(payload.expires_in);
  if (!accessToken || !Number.isFinite(expiresIn) || expiresIn <= 0)
    throw Object.assign(
      new Error("O Shopify devolveu uma resposta de autenticação inválida."),
      { status: 502 },
    );

  const lifetimeMs = expiresIn * 1000;
  const refreshMarginMs = Math.min(5 * 60 * 1000, lifetimeMs * 0.1);
  cachedToken = {
    accessToken,
    refreshAt: Date.now() + lifetimeMs - refreshMarginMs,
  };
  return accessToken;
}

export async function getShopifyAccessToken(
  request: typeof fetch = fetch,
): Promise<string> {
  const configuration = shopifyConfiguration();

  // Client credentials take precedence so a stale static token cannot mask them.
  if (!configuration.hasClientCredentials) return configuration.staticToken;
  if (cachedToken && Date.now() < cachedToken.refreshAt)
    return cachedToken.accessToken;

  pendingTokenRequest ??= requestClientCredentialsToken(request).finally(() => {
    pendingTokenRequest = undefined;
  });
  return pendingTokenRequest;
}

async function executeShopifyQuery<T>(
  query: string,
  variables: Record<string, unknown>,
  request: typeof fetch,
  token: string,
): Promise<Response> {
  const { domain, version } = shopifyConfiguration();
  return request(`https://${domain}/admin/api/${version}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
}

export async function shopifyQuery<T>(
  query: string,
  variables: Record<string, unknown>,
  request: typeof fetch = fetch,
): Promise<T> {
  let response: Response;
  try {
    response = await executeShopifyQuery(
      query,
      variables,
      request,
      await getShopifyAccessToken(request),
    );

    // A cached client-credentials token can be revoked early. Re-acquire it once.
    if (response.status === 401 && shopifyConfiguration().hasClientCredentials) {
      clearShopifyTokenCache();
      response = await executeShopifyQuery(
        query,
        variables,
        request,
        await getShopifyAccessToken(request),
      );
    }
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "status" in error
    )
      throw error;
    throw Object.assign(new Error("Não foi possível contactar o Shopify."), {
      status: 502,
    });
  }

  if (!response.ok)
    throw Object.assign(
      new Error(
        `Shopify respondeu HTTP ${response.status}. Verifica a instalação da app e as permissões read_orders.`,
      ),
      { status: 502 },
    );
  const result = (await response.json()) as { data?: T; errors?: unknown[] };
  if (result.errors?.length || !result.data)
    throw Object.assign(
      new Error(
        "Shopify não disponibilizou os dados. Verifica os scopes, a versão da API e os limites de acesso.",
      ),
      { status: 502 },
    );
  return result.data;
}
