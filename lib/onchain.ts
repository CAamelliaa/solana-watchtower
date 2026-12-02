// Shared, server-side HTTP and pool identity checks.
export class DataError extends Error {
  constructor(readonly code: string, message: string, readonly status = 502, readonly retryAfter?: number) {
    super(message);
  }
}

export function checkAddress(address: string) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
    throw new DataError("INVALID_ADDRESS", "Expected a 32-byte Solana base58 address.", 400);
  }
  let value = 0n;
  for (const ch of address) value = value * 58n + BigInt(alphabet.indexOf(ch));
  let bytes = address.match(/^1*/)?.[0].length ?? 0;
  while (value > 0n) { bytes++; value >>= 8n; }
  if (bytes !== 32) throw new DataError("INVALID_ADDRESS", "Solana public key must decode to 32 bytes.", 400);
}

const embargo = new Map<string, number>();
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
function retrySeconds(header: string | null) {
  if (!header) return 2;
  const delta = /^\d+$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000;
  return Number.isFinite(delta) ? Math.max(1, Math.ceil(delta)) : 2;
}

export async function readJson<T>(url: string, label: string, init?: RequestInit): Promise<T> {
  const host = new URL(url).origin;
  for (let attempt = 0; ; attempt++) {
    const remaining = (embargo.get(host) ?? 0) - Date.now();
    if (remaining > 0) throw new DataError("RATE_LIMITED", label + ": upstream rate limit.", 429, Math.ceil(remaining / 1000));
    let response: Response;
    try {
      response = await fetch(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000) });
      if (response.ok) return await response.json() as T;
    } catch {
      if (!attempt) { await pause(400); continue; }
      throw new DataError("UPSTREAM_UNAVAILABLE", label + ": request failed or invalid JSON after retry.");
    }
    if (response.status === 429) {
      const seconds = retrySeconds(response.headers.get("Retry-After"));
      embargo.set(host, Math.max(embargo.get(host) ?? 0, Date.now() + seconds * 1000));
      if (!attempt && seconds <= 5) { await pause(seconds * 1000 + 10); continue; }
      throw new DataError("RATE_LIMITED", label + ": upstream rate limit.", 429, seconds);
    }
    if (!attempt && (response.status >= 500 || response.status === 408)) { await pause(400); continue; }
    const status = response.status;
    if (status === 401 || status === 403) {
      const body = await response.json().catch(() => null);
      if (Number(body?.status?.error_code) === 10005) {
        throw new DataError("PLAN_REQUIRED", label + " requires another API plan.", 403);
      }
    }
    throw new DataError("UPSTREAM_" + status, label + " returned HTTP " + status + ".", status === 404 ? 404 : 502);
  }
}

export const PRO = "https://pro-api.coingecko.com/api/v3";
export const DEMO = "https://api.coingecko.com/api/v3";
export const PUBLIC = "https://api.geckoterminal.com/api/v2";
export const getApiBase = () => (process.env.COINGECKO_API_BASE || PRO).replace(/\/+$/, "");
export const getApiKey = () => process.env.COINGECKO_API_KEY?.trim() || undefined;

export function provider(publicOnly = false) {
  const key = publicOnly ? undefined : getApiKey();
  const base = key ? getApiBase() : PUBLIC;
  if (base !== PRO && base !== DEMO && !(base === PUBLIC && !key)) {
    throw new DataError("CONFIGURATION", "Use an official CoinGecko Demo or Pro API base.", 500);
  }
  const root = base + (key ? "/onchain" : "") + "/networks/solana";
  const headers: Record<string, string> = {};
  if (key) headers[base === PRO ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = key;
  return { base, get: <T>(path: string) => readJson<{ data: T }>(root + path, path.split("?")[0], { headers }) };
}
export type Provider = ReturnType<typeof provider>;
export type Relation = { data?: { id?: string } };
export interface Pool {
  id: string;
  type: string;
  attributes: {
    address: string; pool_created_at?: string; reserve_in_usd?: string;
    transactions?: { h24?: { buys?: number; sells?: number } };
    price_change_percentage?: { h1?: string; h24?: string };
    volume_usd?: { h24?: string };
  };
  relationships?: { base_token?: Relation; quote_token?: Relation; dex?: Relation };
}

export function poolSide(pool: Pool, mint: string) {
  const id = "solana_" + mint;
  if (pool.relationships?.base_token?.data?.id === id) return "base";
  if (pool.relationships?.quote_token?.data?.id === id) return "quote";
  return undefined;
}
export async function lookupPool(api: Provider, mint: string, requested?: string) {
  let pool: Pool | undefined;
  if (requested) {
    checkAddress(requested);
    pool = (await api.get<Pool>("/pools/" + requested)).data;
    if (!pool || pool.attributes?.address !== requested) throw new DataError("POOL_NOT_FOUND", "Requested pool not found.", 404);
  } else {
    const { data } = await api.get<Pool[]>("/tokens/" + mint + "/pools");
    if (!Array.isArray(data)) throw new DataError("INVALID_RESPONSE", "Invalid pool list.");
    // Preserve provider ranking within a side. Prefer a base pool for attributable USD changes.
    pool = data.find(p => poolSide(p, mint) === "base") ?? data.find(p => poolSide(p, mint) === "quote");
  }
  if (!pool) throw new DataError("POOL_NOT_FOUND", "No indexed Solana pool for this mint.", 404);
  if (pool.type !== "pool" || pool.id !== "solana_" + pool.attributes?.address || !poolSide(pool, mint)) {
    throw new DataError("POOL_MISMATCH", "Pool network, address or token relationship does not match.", 422);
  }
  checkAddress(pool.attributes.address);
  return pool;
}
