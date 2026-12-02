import { findMockToken, genericMockToken } from "./mock";
import { checkAddress, DataError, getApiKey, lookupPool, poolSide, provider, PUBLIC, type Provider } from "./onchain";
import type { TokenRiskInput } from "./types";

export { getApiKey, getApiBase } from "./onchain";
export const useMock = () => !getApiKey();

interface TokenAttrs {
  address: string; symbol: string; name?: string;
  price_usd?: string; fdv_usd?: string; market_cap_usd?: string;
  gt_score?: number; is_honeypot?: unknown;
  buy_tax_percentage?: string; sell_tax_percentage?: string;
  holders?: { distribution_percentage?: { top_10?: string } };
}
interface Resource<T> { id: string; type: string; attributes: T }
function numeric(value: unknown) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return NaN;
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}
function percent(value: unknown) {
  const n = numeric(value);
  return n >= 0 && n <= 100 ? n : NaN;
}
function honeypot(value: unknown) {
  if (value === true || value === "yes" || value === "true") return true;
  if (value === false || value === "no" || value === "false") return false;
  return null;
}
function tokenAttributes(item: Resource<TokenAttrs>, address: string) {
  if (item?.id !== "solana_" + address || item.type !== "token" || item.attributes?.address !== address) {
    throw new DataError("TOKEN_MISMATCH", "Unexpected token identity in Solana response.");
  }
  return item.attributes;
}

// Not indexed or outside the subscribed plan. Transient and rate-limit errors always propagate.
async function optional<T>(api: Provider, path: string) {
  try { return (await api.get<T>(path)).data; }
  catch (e) {
    if (e instanceof DataError && ["PLAN_REQUIRED", "UPSTREAM_403", "UPSTREAM_404"].includes(e.code)) return undefined;
    throw e;
  }
}

const HOUR = 3600;
export function fromHourly(rows: number[][], end: number) {
  // end is an exclusive UTC hour boundary. Require every bar in each window.
  const bars = new Map(rows.filter(r => r.length >= 6 && Number.isInteger(r[0]) && r[0] < end).map(r => [r[0], r]));
  const close = (hoursAgo: number) => numeric(bars.get(end - (hoursAgo + 1) * HOUR)?.[4]);
  const change = (n: number) => close(n) > 0 ? (close(0) / close(n) - 1) * 100 : NaN;
  function volume(offset: number) {
    let sum = 0;
    for (let i = 1; i <= 24; i++) {
      const v = numeric(bars.get(end - (i + offset) * HOUR)?.[5]);
      if (!(v >= 0)) return NaN;
      sum += v;
    }
    return sum;
  }
  const previous = volume(24);
  return { priceChange1hPct: change(1), priceChange24hPct: change(24),
    volume24hUsd: volume(0), volumeSpikeX: previous > 0 ? volume(0) / previous : NaN };
}

const reserves = new Map<string, { at: number; usd: number }[]>();
function liquidityChange(key: string, usd: number, now: number) {
  if (!(usd >= 0)) return NaN;
  const target = now - HOUR * 1000;
  const points = (reserves.get(key) ?? []).filter(p => p.at >= target - 60_000);
  const prior = points.reduce<typeof points[number] | undefined>((best, p) =>
    !best || Math.abs(p.at - target) < Math.abs(best.at - target) ? p : best, undefined);
  points.push({ at: now, usd });
  reserves.delete(key);
  if (reserves.size >= 256) reserves.delete(reserves.keys().next().value!);
  reserves.set(key, points);
  return prior && prior.usd > 0 && Math.abs(prior.at - target) <= 60_000 ? (usd / prior.usd - 1) * 100 : NaN;
}

async function snapshot(api: Provider, address: string): Promise<TokenRiskInput> {
  const path = "/tokens/" + address;
  const attrs = tokenAttributes((await api.get<Resource<TokenAttrs>>(path)).data, address);
  if (!attrs.symbol) throw new DataError("INVALID_RESPONSE", "Token symbol missing.");
  const pool = await lookupPool(api, address);
  const p = pool.attributes;
  const poolPath = "/pools/" + p.address;
  const trades = (await api.get<Resource<{ block_timestamp: string }>[]>(poolPath + "/trades")).data;
  if (!Array.isArray(trades) || trades.some(t => t.type !== "trade" || !t.id?.startsWith("solana_"))) {
    throw new DataError("INVALID_RESPONSE", "Unexpected Solana trades response.");
  }
  const infoRaw = await optional<Resource<TokenAttrs>>(api, path + "/info");
  const info = infoRaw ? tokenAttributes(infoRaw, address) : undefined;
  let top = percent(info?.holders?.distribution_percentage?.top_10);
  if (!Number.isFinite(top) && api.base !== PUBLIC) {
    type Holder = { rank: number; percentage: string; address: string };
    const list = await optional<Resource<{ holders: Holder[] }>>(api, path + "/top_holders?holders=10");
    if (list && list.id !== "solana_" + address) throw new DataError("TOKEN_MISMATCH", "Unexpected holder identity.");
    const holders = list?.attributes?.holders;
    if (Array.isArray(holders) && holders.length === 10 && new Set(holders.map(h => h.address)).size === 10
        && holders.every((h, i) => h.rank === i + 1 && !!h.address)) {
      const total = holders.reduce((sum, h) => sum + percent(h.percentage), 0);
      top = percent(total);
    }
  }
  const side = poolSide(pool, address)!;
  const hourEnd = Math.floor(Date.now() / 3600000) * HOUR;
  const chart = await optional<Resource<{ ohlcv_list: number[][] }>>(api,
    poolPath + "/ohlcv/hour?aggregate=1&limit=49&currency=usd&include_empty_intervals=true&token=" + side);
  const rows = chart?.attributes?.ohlcv_list ?? [];
  if (!Array.isArray(rows)) throw new DataError("INVALID_RESPONSE", "Invalid pool OHLCV series.");
  const history = fromHourly(rows, hourEnd);
  const now = Date.now();
  const created = Date.parse(p.pool_created_at ?? "");
  const reservesUsd = numeric(p.reserve_in_usd);
  const age = created <= now ? (now - created) / 3600000 : NaN;
  const token: TokenRiskInput = {
    address, name: attrs.name, symbol: attrs.symbol, poolAddress: p.address, dex: pool.relationships?.dex?.data?.id,
    priceUsd: numeric(attrs.price_usd), fdvUsd: numeric(attrs.fdv_usd), marketCapUsd: numeric(attrs.market_cap_usd),
    priceChange1hPct: age < 1 ? NaN : side === "base" ? numeric(p.price_change_percentage?.h1) : history.priceChange1hPct,
    priceChange24hPct: age < 24 ? NaN : side === "base" ? numeric(p.price_change_percentage?.h24) : history.priceChange24hPct,
    volume24hUsd: numeric(p.volume_usd?.h24), volumeSpikeX: history.volumeSpikeX,
    liquidityUsd: reservesUsd, liquidityChange1hPct: liquidityChange(api.base + ":" + p.address, reservesUsd, now),
    poolAgeHours: age,
    txCount24h: numeric(p.transactions?.h24?.buys) + numeric(p.transactions?.h24?.sells),
    top10HoldersPct: top, buyTaxPct: percent(info?.buy_tax_percentage), sellTaxPct: percent(info?.sell_tax_percentage),
    honeypotSuspected: honeypot(info?.is_honeypot), gtScore: percent(info?.gt_score),
    recentTradeCount: trades.length, hourlyWindowEnd: new Date(hourEnd * 1000).toISOString(),
  };
  token.missingFields = Object.entries(token).filter(([, v]) => v == null || Number.isNaN(v)).map(([k]) => k);
  return token;
}

type Entry = { until: number; task: Promise<TokenRiskInput> };
const cache = new Map<string, Entry>();
function cached(api: Provider, address: string) {
  checkAddress(address);
  const key = api.base + ":" + address;
  const existing = cache.get(key);
  if (existing && Date.now() < existing.until) return existing.task;
  if (cache.size >= 256) cache.delete(cache.keys().next().value!);
  const entry: Entry = { until: Infinity, task: snapshot(api, address) };
  cache.set(key, entry);
  entry.task.then(() => { entry.until = Date.now() + 30000; }, () => { if (cache.get(key) === entry) cache.delete(key); });
  return entry.task;
}

// Explicit public diagnostic path. The app's no-key contract below remains mock.
export const fetchPublicOnchainToken = (address: string) => cached(provider(true), address);
export async function fetchOnchainToken(
  address: string,
): Promise<{ source: "mock" | "live"; token: TokenRiskInput }> {
  if (useMock()) return { source: "mock", token: findMockToken(address) ?? genericMockToken(address) };
  return { source: "live", token: await cached(provider(), address) };
}
