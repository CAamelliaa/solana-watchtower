import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOCK_TOKENS } from "./mock";
import { assessObservedRisk } from "./observed-risk";
const mint = "So11111111111111111111111111111111111111112";
const pool = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
const epoch = Date.parse("2026-12-02T10:30:00Z");
const token = (more: object) => ({ id: "solana_" + mint, type: "token", attributes: { address: mint, symbol: "SOL", ...more } });
const poolRecord = { id: "solana_" + pool, type: "pool", attributes: {
  address: pool, pool_created_at: "2020-01-01T00:00:00Z", reserve_in_usd: "99", transactions: { h24: { buys: 6, sells: 4 } },
  price_change_percentage: { h1: "-25", h24: "10" },
}, relationships: { base_token: { data: { id: "solana_" + mint } }, dex: { data: { id: "orca" } } } };

function stubApi(options: { holderList?: boolean; quote?: boolean; created?: string } = {}) {
  const get = vi.fn(async (url: string) => {
    let data: unknown;
    if (url.endsWith("/pools")) data = [{ ...poolRecord,
      attributes: { ...poolRecord.attributes, pool_created_at: options.created ?? poolRecord.attributes.pool_created_at },
      relationships: options.quote ? { quote_token: poolRecord.relationships.base_token } : poolRecord.relationships }];
    else if (url.endsWith("/trades")) data = [];
    else if (url.endsWith("/info")) data = token({ is_honeypot: "unknown", gt_score: 0, holders: options.holderList ? undefined : { distribution_percentage: { top_10: "0" } } });
    else if (url.includes("/top_holders?")) data = {id: "solana_" + mint, attributes: {holders: Array.from({length:10},(_,i)=>({rank:i+1,address:"holder"+i,percentage:"2"}))}};
    else if (url.includes("/ohlcv/")) data = { attributes: { ohlcv_list: [] } };
    else data = token({ price_usd: "12.34", market_cap_usd: null });
    return Response.json({ data });
  });
  vi.stubGlobal("fetch", get);
  return get;
}
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(epoch);
  vi.stubEnv("COINGECKO_API_KEY", "fixture");
  vi.stubEnv("COINGECKO_API_BASE", "https://pro-api.coingecko.com/api/v3");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("live adapter", () => {
  it("retains no-key mock mode without network I/O", async () => {
    vi.stubEnv("COINGECKO_API_KEY", " ");
    const get = stubApi();
    const {fetchOnchainToken} = await import("./coingecko");
    expect((await fetchOnchainToken(mint)).source).toBe("mock");
    expect(get).not.toHaveBeenCalled();
  });
  it.each([["pro-api","x-cg-pro-api-key"],["api","x-cg-demo-api-key"]])("uses %s credentials only on its own host", async (host, header) => {
    vi.stubEnv("COINGECKO_API_BASE","https://" + host + ".coingecko.com/api/v3");
    const get = stubApi();
    const {fetchOnchainToken} = await import("./coingecko");
    const result = await fetchOnchainToken(mint);
    expect(get.mock.calls[0]).toEqual(["https://" + host + ".coingecko.com/api/v3/onchain/networks/solana/tokens/" + mint,
      expect.objectContaining({ headers: { [header]: "fixture" }, redirect: "error" })]);
    expect(result.source).toBe("live");
    expect(result.token).toMatchObject({ gtScore: 0, top10HoldersPct: 0, honeypotSuspected: null, priceUsd: 12.34, txCount24h: 10 });
    expect(result.token.marketCapUsd).toBeNaN();
    expect(JSON.parse(JSON.stringify(result.token)).marketCapUsd).toBeNull();
  });
  it("coalesces same-mint requests and expires after 30 seconds", async () => {
    const get = stubApi();
    const {fetchOnchainToken} = await import("./coingecko");
    await Promise.all([fetchOnchainToken(mint),fetchOnchainToken(mint)]);
    expect(get).toHaveBeenCalledTimes(5);
    vi.setSystemTime(epoch + 29999);
    await fetchOnchainToken(mint);
    expect(get).toHaveBeenCalledTimes(5);
    vi.setSystemTime(epoch + 30000);
    await fetchOnchainToken(mint);
    expect(get).toHaveBeenCalledTimes(10);
  });
  it("uses ranked holders for a missing distribution", async () => {
    stubApi({holderList:true});
    expect((await (await import("./coingecko")).fetchOnchainToken(mint)).token.top10HoldersPct).toBe(20);
  });
  it("does not attribute base price changes to the quote mint", async () => {
    const get=stubApi({quote:true});
    const {token}=await (await import("./coingecko")).fetchOnchainToken(mint);
    expect(token.priceChange1hPct).toBeNaN();
    expect(get.mock.calls.some(([url])=>url.endsWith("token=quote"))).toBe(true);
  });
  it("does not claim a 24h change on a new pool", async () => {
    stubApi({created:"2026-12-02T10:20:00Z"});
    const {token}=await (await import("./coingecko")).fetchOnchainToken(mint);
    expect(token.priceChange24hPct).toBeNaN();
    expect(token.priceChange1hPct).toBeNaN();
    expect(token.poolAgeHours).toBeCloseTo(1/6);
  });
  it("compares reserves of the same pool only after an hour of observations", async () => {
    stubApi();
    const {fetchOnchainToken}=await import("./coingecko");
    expect((await fetchOnchainToken(mint)).token.liquidityChange1hPct).toBeNaN();
    vi.setSystemTime(epoch+3600000);
    expect((await fetchOnchainToken(mint)).token.liquidityChange1hPct).toBe(0);
  });
  it("rejects a bad mint and unapproved credential destination before issuing a request", async () => {
    const get = stubApi();
    const {fetchOnchainToken} = await import("./coingecko");
    await expect(fetchOnchainToken("111111111111111111111111111111111")).rejects.toMatchObject({code:"INVALID_ADDRESS"});
    vi.stubEnv("COINGECKO_API_BASE","https://example.com");
    await expect(fetchOnchainToken(mint)).rejects.toMatchObject({code:"CONFIGURATION"});
    expect(get).not.toHaveBeenCalled();
  });
});
describe("request and scoring boundaries", () => {
  it("retries a transient failure exactly once", async () => {
    const get=vi.fn().mockResolvedValueOnce(new Response(null,{status:503})).mockResolvedValueOnce(Response.json({ok:true}));
    vi.stubGlobal("fetch",get);
    const {readJson}=await import("./onchain");
    const pending=readJson("https://example.com/data","sample");
    await vi.advanceTimersByTimeAsync(500);
    await expect(pending).resolves.toEqual({ok:true});
    expect(get).toHaveBeenCalledTimes(2);
  });
  it("honors Retry-After across requests and fails explicitly", async () => {
    const get=vi.fn().mockImplementation(()=>new Response(null,{status:429,headers:{"Retry-After":"30"}}));
    vi.stubGlobal("fetch",get);
    const {readJson}=await import("./onchain");
    for (let i=0;i<2;i++) await expect(readJson("https://example.com/data","sample")).rejects.toMatchObject({code:"RATE_LIMITED",retryAfter:30});
    expect(get).toHaveBeenCalledTimes(1);
  });
  it("conserves unknown rules and allows a known high tax on one side", () => {
    const risk=assessObservedRisk({...MOCK_TOKENS[0],buyTaxPct:NaN,sellTaxPct:12,poolAgeHours:NaN,honeypotSuspected:null});
    expect(risk.reasons.map(r=>r.code)).toEqual(["high_tax"]);
    expect(risk.unassessedRules).toEqual(["new_pool","honeypot_suspected"]);
    expect(risk.summary).toContain("≥25");
  });
  it("requires contiguous completed hours and positive prior volume", async () => {
    const {fromHourly}=await import("./coingecko");
    const end=48*3600;
    const rows=Array.from({length:49},(_,i)=>[i*3600,1,1,1,1,i<24?2:10]);
    expect(fromHourly(rows,end).volumeSpikeX).toBe(5);
    expect(fromHourly(rows.slice(1),end).volumeSpikeX).toBeNaN();
  });
});
