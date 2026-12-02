import { afterEach, expect, it, vi } from "vitest";
import { GET } from "../app/api/brief/route";
import { MOCK_TOKENS } from "./mock";
import { readWatchlist } from "./store";

vi.mock("./store", () => ({ readWatchlist: vi.fn() }));
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("builds a scored mock brief for a single mint using the engine's reasons", async () => {
  vi.stubEnv("COINGECKO_API_KEY", "");
  const token = MOCK_TOKENS.find(t => t.symbol === "MOCKPUMP")!;
  const response = await GET(new Request("http://localhost/api/brief?address=" + token.address));
  const body = await response.json();
  expect(response.status).toBe(200);
  expect(readWatchlist).not.toHaveBeenCalled();
  expect(body).toMatchObject({ source: "mock", count: 1, briefs: [{
    address: token.address, symbol: token.symbol, score: 100, level: "critical",
    summary: expect.stringContaining("MOCKPUMP 100分（critical），1小时流动性下降 41%、1小时跌 32%"),
    reasons: expect.arrayContaining([expect.objectContaining({ code: "price_drop_1h", triggeredValue: -32 })]),
    unassessedRules: [],
  }] });
  expect(new Date(body.scannedAt).toISOString()).toBe(body.scannedAt);
});

it("returns a successful empty brief when the watchlist is empty", async () => {
  vi.stubEnv("COINGECKO_API_KEY", "");
  vi.mocked(readWatchlist).mockResolvedValue([]);
  const response = await GET(new Request("http://localhost/api/brief"));
  expect(response.status).toBe(200);
  expect(readWatchlist).toHaveBeenCalledOnce();
  expect(await response.json()).toEqual({ source: "mock", scannedAt: expect.any(String), count: 0, briefs: [] });
});
